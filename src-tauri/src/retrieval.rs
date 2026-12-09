use crate::{db::{decode_vector, fts_query, read_json, Database}, error::AppError, models::*};
use rusqlite::{params, Connection};
use std::{collections::HashMap, time::Instant};

const FILTERS: &str = "c.kb_id=?1 AND d.enabled=1 AND d.status='indexed' AND s.enabled=1
    AND (?2 IS NULL OR c.book_hash=?2)
    AND (?3 IS NULL OR c.position_index<=?3)
    AND (?4 IS NULL OR c.section_index<=?4)";
const JOINS: &str = "JOIN kb_segments s ON s.id=c.segment_id JOIN kb_documents d ON d.id=c.doc_id";
struct Candidate { hit: RetrievalHit, vector_rank: Option<usize>, keyword_rank: Option<usize> }
fn read_hit(row: &rusqlite::Row<'_>) -> rusqlite::Result<RetrievalHit> {
    let chunk: KbChunk = read_json(row,0)?;
    let segment: KbSegment = read_json(row,1)?;
    let document: KbDocument = read_json(row,2)?;
    Ok(RetrievalHit { chunk_id: chunk.id, segment_id: chunk.segment_id,doc_id: chunk.doc_id,kb_id: chunk.kb_id,
        book_hash: chunk.book_hash,book_title: document.book_title,chapter_title: chunk.chapter_title,
        section_index: chunk.section_index,start_cfi: chunk.start_cfi,end_cfi: chunk.end_cfi,position_index: chunk.position_index,
        chunk_content: chunk.content,segment_content: segment.content,score: 0.0,vector_score: None,keyword_score: None,rerank_score: None })
}
fn cosine(left: &[f32], right: &[f32]) -> Option<f64> {
    if left.len() != right.len() || left.is_empty() { return None; }
    let mut dot = 0.0f64; let mut left_norm = 0.0f64; let mut right_norm = 0.0f64;
    for (&a,&b) in left.iter().zip(right) {
        if !a.is_finite() || !b.is_finite() { return None; }
        let a = f64::from(a); let b = f64::from(b);
        dot += a*b; left_norm += a*a; right_norm += b*b;
    }
    if left_norm == 0.0 || right_norm == 0.0 { return None; }
    Some((dot/(left_norm.sqrt()*right_norm.sqrt())).clamp(0.0,1.0))
}
fn vector_candidates(conn: &Connection, input: &HybridSearchInput, model_key: &str, query: &[f32], count: usize) -> Result<Vec<(RetrievalHit,f64)>,AppError> {
    let sql = format!("SELECT c.id,e.vector FROM kb_chunks c {JOINS}
        JOIN kb_chunk_embeddings e ON e.chunk_id=c.id WHERE {FILTERS} AND e.model_key=?5 AND e.dim=?6");
    let mut statement = conn.prepare(&sql)?;
    let rows = statement.query_map(params![input.kb_id,input.book_hash,input.max_position_index,input.max_section_index,model_key,query.len() as i64],|row| {
        Ok((row.get::<_,String>(0)?,row.get::<_,Vec<u8>>(1)?))
    })?;
    let mut scores = Vec::new();
    for row in rows {
        let (id,bytes) = row?;
        let vector = decode_vector(&bytes)?;
        if let Some(score) = cosine(query,&vector) { scores.push((id,score)); }
    }
    scores.sort_by(|a,b| b.1.total_cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    scores.truncate(count);
    let mut statement = conn.prepare(&format!("SELECT c.data,s.data,d.data FROM kb_chunks c {JOINS} WHERE c.id=?1"))?;
    scores.into_iter().map(|(id,score)| Ok((statement.query_row([id],read_hit)?,score))).collect()
}
fn keyword_candidates(conn: &Connection, input: &HybridSearchInput, count: usize) -> Result<Vec<(RetrievalHit,f64)>,AppError> {
    let query = fts_query(&input.query);
    if query.is_empty() { return Ok(vec![]); }
    let sql = format!("SELECT c.data,s.data,d.data,bm25(kb_chunks_fts) FROM kb_chunks_fts
        JOIN kb_chunks c ON c.id=kb_chunks_fts.chunk_id {JOINS}
        WHERE {FILTERS} AND kb_chunks_fts MATCH ?5 ORDER BY bm25(kb_chunks_fts),c.id LIMIT ?6");
    let mut statement = conn.prepare(&sql)?;
    let rows = statement.query_map(params![input.kb_id,input.book_hash,input.max_position_index,input.max_section_index,query,count as i64],|row| {
        Ok((read_hit(row)?,(-row.get::<_,f64>(3)?).max(0.0)))
    })?;
    let mut hits = rows.collect::<Result<Vec<_>,_>>()?;
    // FTS5 IDF is often around 1e-6 in small local collections. Normalize by the best
    // candidate so keyword thresholds remain meaningful for those collections too.
    let max = hits.first().map_or(0.0,|(_,score)| *score);
    if max > 0.0 { for (_,score) in &mut hits { *score = (*score/max).clamp(0.0,1.0); } }
    Ok(hits)
}
pub fn hybrid_search(db: &Database, input: HybridSearchInput) -> Result<HybridSearchOutput,AppError> {
    let started = Instant::now();
    let count = input.top_k.saturating_mul(input.candidate_multiplier.unwrap_or(4)).max(20);
    let conn = db.lock()?;
    let kb: KnowledgeBase = crate::db::query_one(&conn,"SELECT data FROM knowledge_bases WHERE id=?1",[&input.kb_id])?.ok_or_else(|| AppError::not_found("知识库"))?;
    let model_key = input.model_key.as_deref().unwrap_or(&kb.embedding_model_key);
    let vector = if input.search_method != SearchMethod::FullText {
        match input.query_embedding.as_deref().filter(|query| !query.is_empty()) {
            Some(query) => vector_candidates(&conn,&input,model_key,query,count)?,None => vec![],
        }
    } else { vec![] };
    let keyword = if input.search_method != SearchMethod::Semantic { keyword_candidates(&conn,&input,count)? } else { vec![] };
    let max_rrf = if !vector.is_empty() && !keyword.is_empty() { 2.0/61.0 } else { 1.0/61.0 };
    let mut candidates: HashMap<String,Candidate> = HashMap::with_capacity(vector.len()+keyword.len());
    for (index,(mut hit,score)) in vector.into_iter().enumerate() {
        hit.vector_score = Some(score);
        candidates.insert(hit.chunk_id.clone(),Candidate { hit,vector_rank: Some(index+1),keyword_rank: None });
    }
    for (index,(hit,score)) in keyword.into_iter().enumerate() {
        let candidate = candidates.entry(hit.chunk_id.clone()).or_insert(Candidate { hit,vector_rank: None,keyword_rank: None });
        candidate.hit.keyword_score = Some(score); candidate.keyword_rank = Some(index+1);
    }
    let candidate_count = candidates.len();
    let mut parents: HashMap<String,RetrievalHit> = HashMap::with_capacity(candidates.len());
    for (_,mut candidate) in candidates {
        let vector_score = candidate.hit.vector_score.unwrap_or(0.0);
        let keyword_score = candidate.hit.keyword_score.unwrap_or(0.0);
        candidate.hit.score = match input.search_method {
            SearchMethod::Semantic => vector_score,SearchMethod::FullText => keyword_score,
            SearchMethod::Hybrid if input.rerank_mode == RerankMode::WeightedScore => {
                let denominator = (input.vector_weight+input.keyword_weight).max(1e-6);
                ((input.vector_weight*vector_score+input.keyword_weight*keyword_score)/denominator).clamp(0.0,1.0)
            },SearchMethod::Hybrid => {
                let rank_score = |rank: Option<usize>| rank.map_or(0.0,|rank| 1.0/(60.0+rank as f64));
                ((rank_score(candidate.vector_rank)+rank_score(candidate.keyword_rank))/max_rrf).clamp(0.0,1.0)
            },
        };
        match parents.entry(candidate.hit.segment_id.clone()) {
            std::collections::hash_map::Entry::Vacant(entry) => { entry.insert(candidate.hit); },
            std::collections::hash_map::Entry::Occupied(mut entry) => {
                let old = entry.get();
                if candidate.hit.score > old.score || (candidate.hit.score == old.score && candidate.hit.chunk_id < old.chunk_id) { entry.insert(candidate.hit); }
            },
        }
    }
    let mut hits: Vec<RetrievalHit> = parents.into_values().filter(|hit| !input.apply_final_threshold || !input.score_threshold_enabled || hit.score >= input.score_threshold).collect();
    hits.sort_by(|a,b| b.score.total_cmp(&a.score).then_with(|| a.chunk_id.cmp(&b.chunk_id)));
    hits.truncate(if input.apply_final_threshold { input.top_k } else { count });
    Ok(HybridSearchOutput { hits,candidate_count,latency_ms: started.elapsed().as_secs_f64()*1000.0 })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::tests::{fixture,index_input};

    fn search_input(kb: &KnowledgeBase) -> HybridSearchInput {
        HybridSearchInput {
            kb_id: kb.id.clone(),query: "中国".into(),query_embedding: Some(vec![1.0,0.0]),model_key: None,
            book_hash: None,max_position_index: None,max_section_index: None,search_method: SearchMethod::Hybrid,
            top_k: 6,candidate_multiplier: None,rerank_mode: RerankMode::Rrf,vector_weight: 0.7,keyword_weight: 0.3,
            score_threshold_enabled: false,score_threshold: 0.35,apply_final_threshold: true,
        }
    }
    fn indexed_fixture() -> (Database,KnowledgeBase,KbDocument) {
        let (db,kb) = fixture(); let mut input = index_input(&kb);
        let mut segment = input.segments[0].clone(); segment.id = "segment-2".into(); segment.section_index = 2;
        segment.position_index = 20; segment.content = "中国，未来章节的内容".into();
        let mut chunk = input.chunks[0].clone(); chunk.id = "chunk-2".into(); chunk.segment_id = segment.id.clone();
        chunk.section_index = 2; chunk.position_index = 20; chunk.content = segment.content.clone(); chunk.embedding = Some(vec![0.0,1.0]);
        input.segments.push(segment); input.chunks.push(chunk);
        let mut sibling = input.chunks[0].clone(); sibling.id = "chunk-sibling".into(); sibling.embedding = Some(vec![0.8,0.2]);
        input.chunks.push(sibling);
        let doc = db.commit_indexed_book(input).unwrap(); (db,kb,doc)
    }
    #[test]
    fn semantic_cosine_and_hybrid_rrf_deduplicate_parent_segments() {
        let (db,kb,_) = indexed_fixture(); let mut input = search_input(&kb);
        input.search_method = SearchMethod::Semantic;
        let semantic = hybrid_search(&db,input.clone()).unwrap();
        assert_eq!(semantic.hits[0].chunk_id,"chunk-1"); assert_eq!(semantic.hits[0].score,1.0);
        let unrelated = semantic.hits.iter().find(|hit| hit.segment_id == "segment-2").unwrap(); assert_eq!(unrelated.score,0.0);
        assert_eq!(semantic.hits.len(),2);
        input.search_method = SearchMethod::Hybrid;
        let hybrid = hybrid_search(&db,input).unwrap();
        assert_eq!(hybrid.hits.len(),2); assert_eq!(hybrid.candidate_count,3);
        assert!(hybrid.hits.iter().all(|hit| hit.score >= 0.0 && hit.score <= 1.0));
        assert!(hybrid.hits.iter().all(|hit| !hit.segment_content.is_empty()));
    }
    #[test]
    fn spoiler_boundaries_apply_to_both_retrieval_branches() {
        let (db,kb,_) = indexed_fixture();
        for method in [SearchMethod::Semantic,SearchMethod::FullText,SearchMethod::Hybrid] {
            let mut input = search_input(&kb); input.search_method = method;
            input.max_position_index = Some(0);
            let positional = hybrid_search(&db,input.clone()).unwrap(); assert_eq!(positional.hits.len(),1); assert_eq!(positional.hits[0].segment_id,"segment-1");
            input.max_position_index = None; input.max_section_index = Some(0);
            let sectional = hybrid_search(&db,input.clone()).unwrap(); assert_eq!(sectional.hits.len(),1); assert_eq!(sectional.hits[0].section_index,0);
            input.book_hash = Some("different-book".into()); assert!(hybrid_search(&db,input).unwrap().hits.is_empty());
        }
    }
    #[test]
    fn disabled_segments_documents_and_wrong_models_are_excluded() {
        let (db,kb,doc) = indexed_fixture(); let input = search_input(&kb);
        db.toggle_kb_segment("segment-1",false).unwrap();
        let hits = hybrid_search(&db,input.clone()).unwrap().hits; assert_eq!(hits.len(),1); assert_eq!(hits[0].segment_id,"segment-2");
        db.toggle_kb_document(&doc.id,false).unwrap(); assert!(hybrid_search(&db,input.clone()).unwrap().hits.is_empty());
        db.toggle_kb_document(&doc.id,true).unwrap();
        let mut wrong_model = input; wrong_model.search_method = SearchMethod::Semantic; wrong_model.model_key = Some("other-model".into());
        assert!(hybrid_search(&db,wrong_model).unwrap().hits.is_empty());
    }
    #[test]
    fn final_threshold_and_external_reranking_candidate_limit_are_separate() {
        let (db,kb,_) = indexed_fixture(); let mut input = search_input(&kb);
        input.search_method = SearchMethod::Semantic; input.top_k = 1; input.score_threshold_enabled = true; input.score_threshold = 0.35;
        let final_hits = hybrid_search(&db,input.clone()).unwrap().hits; assert_eq!(final_hits.len(),1); assert_eq!(final_hits[0].chunk_id,"chunk-1");
        input.apply_final_threshold = false;
        let candidates = hybrid_search(&db,input.clone()).unwrap().hits; assert_eq!(candidates.len(),2);
        input.apply_final_threshold = true; input.search_method = SearchMethod::Hybrid; input.rerank_mode = RerankMode::WeightedScore;
        input.vector_weight = 1.0; input.keyword_weight = 0.0;
        let weighted = hybrid_search(&db,input).unwrap().hits; assert_eq!(weighted[0].score,1.0);
    }
}
