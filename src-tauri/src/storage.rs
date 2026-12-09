use crate::{db::{now, Database}, error::AppError, models::*};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{codecs::jpeg::JpegEncoder, imageops::FilterType};
use md5::{Digest, Md5};
use quick_xml::{events::{BytesStart, Event}, Reader};
use sha2::Sha256;
use regex::{Captures, Regex};
use std::{collections::HashMap, fs::{self, File, OpenOptions}, io::{Read, Seek, SeekFrom, Write}, path::{Component, Path, PathBuf}, sync::LazyLock};
use tauri::Manager;

pub struct Storage { pub data_dir: PathBuf, pub file_lock: std::sync::Mutex<()> }
impl Storage {
    pub fn new(data_dir: PathBuf) -> Result<Self, AppError> {
        fs::create_dir_all(data_dir.join("books"))?;
        fs::create_dir_all(data_dir.join("covers"))?;
        Ok(Self { data_dir, file_lock: std::sync::Mutex::new(()) })
    }
}
fn on_c_drive(path: &Path) -> bool {
    let normalized = path.to_string_lossy().replace('\\',"/").to_ascii_lowercase();
    normalized.trim_start_matches("//?/").starts_with("c:")
}
fn project_data_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap_or(Path::new(".")).join("folio-data")
}
pub fn resolve_data_dir(app: &tauri::AppHandle) -> PathBuf {
    if let Some(value) = std::env::var_os("FOLIO_DATA_DIR").filter(|v| !v.to_string_lossy().trim().is_empty()) {
        let path = PathBuf::from(value);
        let path = if path.is_absolute() { path } else {
            std::env::current_dir().map(|cwd| cwd.join(&path)).unwrap_or_else(|_| project_data_dir().join(&path))
        };
        if !on_c_drive(&path) { return path; }
        // The installation is explicitly D:-isolated, including an accidental C: override.
        return project_data_dir();
    }
    if let Ok(cwd) = std::env::current_dir() {
        if !on_c_drive(&cwd) && (cwd.join("src-tauri").is_dir() || cwd.join("package.json").is_file()) {
            return cwd.join("folio-data");
        }
        if cwd.file_name().is_some_and(|name| name == "src-tauri") && !on_c_drive(&cwd) {
            if let Some(parent) = cwd.parent().filter(|parent| parent.join("package.json").is_file()) { return parent.join("folio-data"); }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            let normalized = parent.to_string_lossy().replace('\\',"/").to_ascii_lowercase();
            if normalized.split('/').any(|part| part == "cargo-target") { return project_data_dir(); }
            if !on_c_drive(parent) && !normalized.starts_with("c:/program files") {
                let probe = parent.join(format!(".folio-write-{}",uuid::Uuid::new_v4()));
                if let Ok(file) = OpenOptions::new().write(true).create_new(true).open(&probe) {
                    drop(file); let _ = fs::remove_file(probe); return parent.join("folio-data");
                }
            }
        }
    }
    app.path().app_data_dir().ok().filter(|path| !on_c_drive(path)).unwrap_or_else(project_data_dir)
}
pub fn partial_md5(path: &Path) -> Result<String, AppError> {
    let mut file = File::open(path)?; let len = file.metadata()?.len();
    let mut hasher = Md5::new(); let mut buffer = [0u8;1024];
    for i in 0..10 {
        let start = 1024u64.wrapping_shl(2*i).min(len);
        if start >= len { break; }
        let count = (len-start).min(1024) as usize;
        file.seek(SeekFrom::Start(start))?; file.read_exact(&mut buffer[..count])?;
        hasher.update(&buffer[..count]);
    }
    Ok(format!("{:x}",hasher.finalize()))
}
pub fn detect_format(path: &Path) -> Option<BookFormat> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "epub" => Some(BookFormat::Epub), "pdf" => Some(BookFormat::Pdf), "mobi" => Some(BookFormat::Mobi),
        "azw3" => Some(BookFormat::Azw3), "azw" => Some(BookFormat::Azw), "fb2" => Some(BookFormat::Fb2),
        "cbz" => Some(BookFormat::Cbz), "txt" => Some(BookFormat::Txt),
        "html" | "htm" | "xhtml" => Some(BookFormat::Html), "md" | "markdown" => Some(BookFormat::Md), _ => None,
    }
}
pub fn book_path(data_dir: &Path, book: &Book) -> Result<PathBuf, AppError> {
    validate_hash(&book.hash)?;
    let extension = match book.format { BookFormat::Epub => "epub",BookFormat::Pdf => "pdf",BookFormat::Mobi => "mobi",
        BookFormat::Azw3 => "azw3",BookFormat::Azw => "azw",BookFormat::Fb2 => "fb2",BookFormat::Cbz => "cbz",BookFormat::Txt => "txt",
        BookFormat::Html => "html",BookFormat::Md => "md" };
    Ok(data_dir.join("books").join(format!("{}.{extension}",book.hash)))
}
fn validate_hash(hash: &str) -> Result<(), AppError> {
    if hash.is_empty() || !hash.bytes().all(|ch| ch.is_ascii_hexdigit()) { return Err(AppError::Message("图书标识无效".into())); }
    Ok(())
}
fn full_hash(path: &Path) -> Result<String,AppError> {
    let mut hasher = Sha256::new(); let mut file = File::open(path)?; let mut bytes = [0u8;65536];
    loop { let count = file.read(&mut bytes)?; if count == 0 { break; } hasher.update(&bytes[..count]); }
    Ok(format!("{:x}",hasher.finalize()))
}
fn same_file_content(left: &Path, right: &Path) -> Result<bool,AppError> {
    if left.metadata()?.len() != right.metadata()?.len() { return Ok(false); }
    let mut left = File::open(left)?; let mut right = File::open(right)?;
    let mut a = [0u8;65536]; let mut b = [0u8;65536];
    loop { let count = left.read(&mut a)?; if count == 0 { return Ok(true); } right.read_exact(&mut b[..count])?; if a[..count] != b[..count] { return Ok(false); } }
}
const MAX_INLINE_IMAGE_BYTES: u64 = 20 * 1024 * 1024;
static HTML_SRC_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?i)(\bsrc\s*=\s*)(?:"([^"]*)"|'([^']*)')"#).unwrap());
static MD_IMAGE_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(!\[[^\]\n]*\]\(\s*)(?:<([^>\n]+)>|([^)\s]+))"#).unwrap());
static MD_REFERENCE_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?m)^([ ]{0,3}\[[^\]\n]+\]:[ \t]*)(?:<([^>\n]+)>|(\S+))"#).unwrap());

fn image_mime(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"), "jpg" | "jpeg" => Some("image/jpeg"), "gif" => Some("image/gif"), "webp" => Some("image/webp"),
        "svg" => Some("image/svg+xml"), "bmp" => Some("image/bmp"), "avif" => Some("image/avif"), "ico" => Some("image/x-icon"), _ => None,
    }
}
/// Resolves a document-relative (or absolute / file://) image reference into a data URL.
fn inline_image(base_dir: &Path, reference: &str) -> Option<String> {
    let reference = reference.trim();
    let lower = reference.to_ascii_lowercase();
    if reference.is_empty() || reference.starts_with('#') || reference.starts_with("//")
        || ["http:", "https:", "data:", "blob:", "mailto:", "javascript:"].iter().any(|scheme| lower.starts_with(scheme)) { return None; }
    let without_query = reference.split(['?', '#']).next()?;
    let decoded = percent_encoding::percent_decode_str(without_query).decode_utf8().ok()?;
    let decoded = decoded.strip_prefix("file:///").or_else(|| decoded.strip_prefix("file://")).unwrap_or(&decoded);
    let path = Path::new(decoded);
    let path = if path.is_absolute() { path.to_path_buf() } else { base_dir.join(path) };
    let mime = image_mime(&path)?;
    let metadata = fs::metadata(&path).ok()?;
    if !metadata.is_file() || metadata.len() > MAX_INLINE_IMAGE_BYTES { return None; }
    Some(format!("data:{mime};base64,{}", STANDARD.encode(fs::read(&path).ok()?)))
}
fn replace_references(text: &str, pattern: &Regex, base_dir: &Path, quote: bool, count: &mut usize) -> String {
    pattern.replace_all(text, |captures: &Captures<'_>| {
        let whole = captures.get(0).map_or("", |m| m.as_str()).to_owned();
        let reference = captures.get(2).or_else(|| captures.get(3)).map_or("", |m| m.as_str());
        match inline_image(base_dir, reference) {
            Some(url) => { *count += 1; if quote { format!("{}\"{url}\"", &captures[1]) } else { format!("{}{url}", &captures[1]) } },
            None => whole,
        }
    }).into_owned()
}
/// HTML and Markdown books reference images by relative path. The library keeps only one file,
/// so local images are embedded into the stored copy. Returns `None` when nothing changes.
pub fn embed_local_images(source: &Path, format: BookFormat) -> Option<Vec<u8>> {
    if !matches!(format, BookFormat::Html | BookFormat::Md) { return None; }
    let bytes = fs::read(source).ok()?;
    let text = std::str::from_utf8(bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes)).ok()?;
    let base_dir = source.parent().unwrap_or(Path::new("."));
    let mut count = 0;
    let mut output = replace_references(text, &HTML_SRC_RE, base_dir, true, &mut count);
    if format == BookFormat::Md {
        output = replace_references(&output, &MD_IMAGE_RE, base_dir, false, &mut count);
        output = replace_references(&output, &MD_REFERENCE_RE, base_dir, false, &mut count);
    }
    (count > 0).then(|| output.into_bytes())
}

pub fn import_book(db: &Database, data_dir: &Path, source: &Path) -> Result<ImportBookResult,AppError> {
    let format = detect_format(source).ok_or_else(|| AppError::Message("不支持的电子书格式".into()))?;
    let prepared = embed_local_images(source, format);
    let mut hash = partial_md5(source)?;
    if let Some(book) = db.get_book(&hash)? {
        let stored = book_path(data_dir,&book)?;
        let same = stored.exists() && match &prepared { Some(bytes) => fs::read(&stored)? == *bytes, None => same_file_content(source,&stored)? };
        if same { return Ok(ImportBookResult { book,duplicate: true }); }
        // Sampling collisions, particularly sub-1KiB books, must never overwrite another book.
        hash = full_hash(source)?;
        if let Some(book) = db.get_book(&hash)? { return Ok(ImportBookResult { book,duplicate: true }); }
    }
    let timestamp = now();
    let mut book = Book { hash,title: source.file_stem().unwrap_or_default().to_string_lossy().into_owned(),author: String::new(),format,
        file_name: source.file_name().unwrap_or_default().to_string_lossy().into_owned(),file_size: source.metadata()?.len(),has_cover: false,cover_url: None,
        description: None,language: None,publisher: None,tags: vec![],status: ReadingStatus::Unread,progress: 0.0,
        last_location: None,last_chapter: None,added_at: timestamp,updated_at: timestamp,last_opened_at: None };
    if format == BookFormat::Epub {
        // EPUB metadata is a fast path. The reader can repair malformed or incomplete metadata on opening.
        match extract_epub_metadata(source,data_dir,&book.hash) {
            Ok(metadata) => {
                if let Some(title) = metadata.title.filter(|v| !v.trim().is_empty()) { book.title = title; }
                book.author = metadata.authors.join(", "); book.description = metadata.description;
                book.language = metadata.language; book.publisher = metadata.publisher; book.has_cover = metadata.has_cover;
            }
            Err(error) => eprintln!("EPUB 元数据解析失败：{error}"),
        }
    }
    let destination = book_path(data_dir,&book)?;
    let temporary = destination.with_extension(format!("{}.tmp",uuid::Uuid::new_v4()));
    match &prepared { Some(bytes) => fs::write(&temporary,bytes)?, None => { fs::copy(source,&temporary)?; } }
    if let Err(error) = fs::rename(&temporary,&destination) { let _ = fs::remove_file(&temporary); return Err(error.into()); }
    if let Err(error) = db.put_book(&book) {
        let _ = fs::remove_file(&destination); let _ = fs::remove_file(data_dir.join("covers").join(format!("{}.jpg",book.hash)));
        return Err(error);
    }
    Ok(ImportBookResult { book,duplicate: false })
}
#[derive(Default)]
struct EpubMetadata { title: Option<String>, authors: Vec<String>, description: Option<String>, language: Option<String>, publisher: Option<String>, has_cover: bool }
fn xml_error(error: impl std::fmt::Display) -> AppError { AppError::Message(format!("EPUB XML 错误：{error}")) }
fn attributes(event: &BytesStart<'_>, reader: &Reader<&[u8]>) -> Result<HashMap<String,String>,AppError> {
    event.attributes().map(|attribute| {
        let attribute = attribute.map_err(xml_error)?;
        Ok((String::from_utf8_lossy(attribute.key.as_ref()).into_owned(),attribute.decode_and_unescape_value(reader.decoder()).map_err(xml_error)?.into_owned()))
    }).collect()
}
fn zip_text(archive: &mut zip::ZipArchive<File>, name: &str) -> Result<String,AppError> {
    let mut text = String::new(); archive.by_name(name)?.read_to_string(&mut text)?; Ok(text)
}
fn zip_relative(base: &str, href: &str) -> String {
    let path = Path::new(base).parent().unwrap_or(Path::new("")).join(href.replace('\\',"/"));
    let mut parts = Vec::new();
    for component in path.components() {
        match component { Component::ParentDir => { parts.pop(); },Component::Normal(part) => parts.push(part.to_string_lossy().into_owned()),_ => {} }
    }
    parts.join("/")
}
fn extract_epub_metadata(path: &Path, data_dir: &Path, hash: &str) -> Result<EpubMetadata,AppError> {
    let mut archive = zip::ZipArchive::new(File::open(path)?)?;
    let container = zip_text(&mut archive,"META-INF/container.xml")?;
    let mut reader = Reader::from_str(&container); let mut opf_path = None;
    loop {
        match reader.read_event().map_err(xml_error)? {
            Event::Start(event) | Event::Empty(event) if event.local_name().as_ref() == b"rootfile" => {
                if let Some(path) = attributes(&event,&reader)?.remove("full-path") { opf_path = Some(path); break; }
            }, Event::Eof => break,_ => {},
        }
    }
    let opf_path = opf_path.ok_or_else(|| AppError::Message("EPUB 缺少 OPF 文件".into()))?;
    let opf = zip_text(&mut archive,&opf_path)?;
    let mut reader = Reader::from_str(&opf); let mut metadata = EpubMetadata::default();
    reader.config_mut().expand_empty_elements = true;
    let mut cover_id = None; let mut cover_href = None; let mut manifest = HashMap::new();
    let mut depth = 0usize; let mut active: Option<(Vec<u8>,usize,String)> = None;
    loop {
        match reader.read_event().map_err(xml_error)? {
            Event::Start(event) => {
                let name = event.local_name().as_ref().to_vec();
                let attrs = attributes(&event,&reader)?;
                if name == b"meta" && attrs.get("name").is_some_and(|v| v.eq_ignore_ascii_case("cover")) { cover_id = attrs.get("content").cloned(); }
                if name == b"item" {
                    if let (Some(id),Some(href)) = (attrs.get("id"),attrs.get("href")) { manifest.insert(id.clone(),href.clone()); }
                    if attrs.get("properties").is_some_and(|v| v.split_whitespace().any(|p| p == "cover-image")) { cover_href = attrs.get("href").cloned(); }
                }
                depth += 1;
                if active.is_none() && matches!(name.as_slice(),b"title" | b"creator" | b"description" | b"language" | b"publisher") { active = Some((name,depth,String::new())); }
            },
            Event::Text(event) => { if let Some((_,_,text)) = &mut active { text.push_str(&event.unescape().map_err(xml_error)?); } },
            Event::CData(event) => { if let Some((_,_,text)) = &mut active { text.push_str(&reader.decoder().decode(event.as_ref()).map_err(xml_error)?); } },
            Event::End(_) => {
                if active.as_ref().is_some_and(|(_,at,_)| *at == depth) {
                    if let Some((name,_,text)) = active.take() {
                        let text = text.trim().to_owned();
                        match name.as_slice() { b"title" if metadata.title.is_none() => metadata.title = Some(text),b"creator" => metadata.authors.push(text),
                            b"description" => metadata.description = Some(text),b"language" => metadata.language = Some(text),b"publisher" => metadata.publisher = Some(text),_ => {} }
                    }
                }
                depth = depth.saturating_sub(1);
            }, Event::Eof => break,_ => {},
        }
    }
    let href = cover_href.or_else(|| cover_id.and_then(|id| manifest.remove(&id)));
    if let Some(href) = href {
        let name = zip_relative(&opf_path,&href);
        if let Ok(mut entry) = archive.by_name(&name) {
            let mut bytes = Vec::new(); entry.read_to_end(&mut bytes)?;
            match save_cover_bytes(data_dir,hash,&bytes) { Ok(()) => metadata.has_cover = true,Err(error) => eprintln!("EPUB 封面解析失败：{error}") }
        }
    }
    Ok(metadata)
}
fn save_cover_bytes(data_dir: &Path, hash: &str, bytes: &[u8]) -> Result<(),AppError> {
    validate_hash(hash)?;
    let image = image::load_from_memory(bytes)?;
    let image = if image.width().max(image.height()) > 600 { image.resize(600,600,FilterType::Triangle) } else { image };
    let image = image.to_rgb8(); let destination = data_dir.join("covers").join(format!("{hash}.jpg"));
    let temporary = destination.with_extension(format!("{}.tmp",uuid::Uuid::new_v4()));
    let mut file = File::create(&temporary)?;
    let result = JpegEncoder::new_with_quality(&mut file,85).encode(image.as_raw(),image.width(),image.height(),image::ExtendedColorType::Rgb8);
    if let Err(error) = result { drop(file); let _ = fs::remove_file(&temporary); return Err(error.into()); }
    file.sync_all()?; drop(file);
    if let Err(error) = fs::rename(&temporary,&destination) { let _ = fs::remove_file(&temporary); return Err(error.into()); }
    Ok(())
}
pub fn save_cover_from_base64(data_dir: &Path, hash: &str, value: &str) -> Result<(),AppError> {
    let encoded = if value.starts_with("data:") { value.split_once(',').map(|(_,value)| value).ok_or_else(|| AppError::Message("封面 data URL 无效".into()))? } else { value };
    let decoded = STANDARD.decode(encoded.trim())?; save_cover_bytes(data_dir,hash,&decoded)
}
pub fn read_cover_data_url(data_dir: &Path, hash: &str) -> Result<Option<String>,AppError> {
    validate_hash(hash)?;
    match fs::read(data_dir.join("covers").join(format!("{hash}.jpg"))) {
        Ok(bytes) => Ok(Some(format!("data:image/jpeg;base64,{}",STANDARD.encode(bytes)))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),Err(error) => Err(error.into()),
    }
}
fn hidden_directory(entry: &walkdir::DirEntry) -> bool {
    if !entry.file_type().is_dir() { return false; }
    if entry.file_name().to_string_lossy().starts_with('.') { return true; }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if entry.metadata().is_ok_and(|metadata| metadata.file_attributes() & 0x2 != 0) { return true; }
    }
    false
}
pub fn scan_directory_for_books(dir: &Path) -> Result<Vec<ScannedBookFile>,AppError> {
    if !dir.is_dir() { return Err(AppError::Message("请选择有效文件夹".into())); }
    let mut output = Vec::new();
    for entry in walkdir::WalkDir::new(dir).into_iter().filter_entry(|entry| entry.depth() == 0 || !hidden_directory(entry)) {
        let entry = entry.map_err(|error| AppError::Message(error.to_string()))?;
        if entry.file_type().is_file() {
            if let Some(format) = detect_format(entry.path()) {
                output.push(ScannedBookFile { path: entry.path().to_string_lossy().into_owned(),file_name: entry.file_name().to_string_lossy().into_owned(),format,
                    file_size: entry.metadata().map_err(|error| AppError::Message(error.to_string()))?.len() });
            }
        }
    }
    output.sort_by(|a,b| a.path.cmp(&b.path)); Ok(output)
}
pub fn load_settings(data_dir: &Path) -> Result<AppSettings,AppError> {
    match fs::read(data_dir.join("settings.json")) {
        Ok(bytes) => Ok(serde_json::from_slice(&bytes)?),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => { let settings = AppSettings::default(); save_settings(data_dir,&settings)?; Ok(settings) },
        Err(error) => Err(error.into()),
    }
}
pub fn save_settings(data_dir: &Path, settings: &AppSettings) -> Result<(),AppError> {
    let temporary = data_dir.join(format!("settings.{}.tmp",uuid::Uuid::new_v4()));
    let mut file = File::create(&temporary)?; file.write_all(&serde_json::to_vec_pretty(settings)?)?; file.sync_all()?; drop(file);
    if let Err(error) = fs::rename(&temporary,data_dir.join("settings.json")) { let _ = fs::remove_file(temporary); return Err(error.into()); }
    Ok(())
}
pub fn get_storage_stats(db: &Database, data_dir: &Path) -> Result<StorageStats,AppError> {
    let (books_count,embedding_cache_entries) = db.storage_counts()?;
    let mut books_bytes = 0;
    for entry in walkdir::WalkDir::new(data_dir.join("books")) {
        let entry = entry.map_err(|error| AppError::Message(error.to_string()))?;
        if entry.file_type().is_file() { books_bytes += entry.metadata().map_err(|error| AppError::Message(error.to_string()))?.len(); }
    }
    let db_bytes = match fs::metadata(data_dir.join("folio.db")) { Ok(meta) => meta.len(),Err(error) if error.kind() == std::io::ErrorKind::NotFound => 0,Err(error) => return Err(error.into()) };
    Ok(StorageStats { data_dir: data_dir.to_string_lossy().into_owned(),books_count,books_bytes,db_bytes,embedding_cache_entries })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn temporary_dir() -> tempfile::TempDir {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        tempfile::Builder::new().prefix("folio-storage-test-").tempdir_in(root).unwrap()
    }
    #[test]
    fn sampling_hash_reads_exact_requested_offsets_and_partial_tail() {
        let directory = temporary_dir(); let path = directory.path().join("sample.txt");
        let data: Vec<u8> = (0..5000).map(|n| (n%251) as u8).collect(); fs::write(&path,&data).unwrap();
        let mut expected = Md5::new(); expected.update(&data[1024..2048]); expected.update(&data[4096..5000]);
        assert_eq!(partial_md5(&path).unwrap(),format!("{:x}",expected.finalize()));
        fs::write(&path,b"short").unwrap(); assert_eq!(partial_md5(&path).unwrap(),"d41d8cd98f00b204e9800998ecf8427e");
        fs::write(&path,[]).unwrap(); assert_eq!(partial_md5(&path).unwrap(),"d41d8cd98f00b204e9800998ecf8427e");
    }
    #[test]
    fn sample_collisions_preserve_distinct_small_books_and_duplicates() {
        let directory = temporary_dir(); let storage = Storage::new(directory.path().join("data")).unwrap();
        let db = Database::open(&storage.data_dir.join("folio.db")).unwrap();
        let first_path = directory.path().join("first.txt"); let second_path = directory.path().join("second.txt");
        fs::write(&first_path,"第一本").unwrap(); fs::write(&second_path,"第二本").unwrap();
        let first = import_book(&db,&storage.data_dir,&first_path).unwrap();
        let second = import_book(&db,&storage.data_dir,&second_path).unwrap();
        assert_ne!(first.book.hash,second.book.hash);
        assert_eq!(fs::read(book_path(&storage.data_dir,&first.book).unwrap()).unwrap(),"第一本".as_bytes());
        let duplicate = import_book(&db,&storage.data_dir,&second_path).unwrap(); assert!(duplicate.duplicate); assert_eq!(duplicate.book.hash,second.book.hash);
    }
    #[test]
    fn epub_metadata_and_cover_are_extracted_from_relative_manifest() {
        let directory = temporary_dir(); let storage = Storage::new(directory.path().join("data")).unwrap();
        let path = directory.path().join("sample.epub");
        let mut archive = zip::ZipWriter::new(File::create(&path).unwrap());
        let options = zip::write::SimpleFileOptions::default();
        archive.start_file("META-INF/container.xml",options).unwrap();
        archive.write_all(br#"<container><rootfiles><rootfile full-path="OPS/package.opf"/></rootfiles></container>"#).unwrap();
        archive.start_file("OPS/package.opf",options).unwrap();
        archive.write_all("<package xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><metadata><dc:title>测试 &amp; 书</dc:title><dc:creator>作者</dc:creator><dc:language>zh-CN</dc:language><dc:description>简介</dc:description><dc:publisher>出版社</dc:publisher></metadata><manifest><item id=\"cover\" href=\"images/cover.jpg\" properties=\"cover-image\"/></manifest></package>".as_bytes()).unwrap();
        let image = image::RgbImage::from_pixel(1200,800,image::Rgb([180,120,80]));
        let mut cover = Vec::new(); JpegEncoder::new_with_quality(&mut cover,90).encode_image(&image).unwrap();
        archive.start_file("OPS/images/cover.jpg",options).unwrap(); archive.write_all(&cover).unwrap(); archive.finish().unwrap();
        let metadata = extract_epub_metadata(&path,&storage.data_dir,"abcd").unwrap();
        assert_eq!(metadata.title.as_deref(),Some("测试 & 书")); assert_eq!(metadata.authors,vec!["作者"]); assert!(metadata.has_cover);
        let saved = image::open(storage.data_dir.join("covers/abcd.jpg")).unwrap(); assert_eq!((saved.width(),saved.height()),(600,400));
        assert!(read_cover_data_url(&storage.data_dir,"abcd").unwrap().unwrap().starts_with("data:image/jpeg;base64,"));
    }
    #[test]
    fn html_and_markdown_local_images_are_embedded() {
        let directory = temporary_dir();
        fs::create_dir_all(directory.path().join("img dir")).unwrap();
        fs::write(directory.path().join("img dir/a.png"), [137u8, 80, 78, 71]).unwrap();
        let markdown = directory.path().join("note.md");
        fs::write(&markdown, "# 标题\n\n![图](img%20dir/a.png \"t\")\n![远程](https://example.com/x.png)\n![缺失](missing.png)\n<img src='img dir/a.png'>\n\n[ref]: <img dir/a.png>\n").unwrap();
        let output = String::from_utf8(embed_local_images(&markdown, BookFormat::Md).unwrap()).unwrap();
        assert_eq!(output.matches("data:image/png;base64,iVBORw==").count(), 3);
        assert!(output.contains("![远程](https://example.com/x.png)") && output.contains("![缺失](missing.png)"));
        assert!(output.contains("<img src=\"data:image/png"));
        let html = directory.path().join("page.html");
        fs::write(&html, "<p>无图片</p><img src=\"https://example.com/a.png\">").unwrap();
        assert!(embed_local_images(&html, BookFormat::Html).is_none());
        assert_eq!(detect_format(&html), Some(BookFormat::Html));
        assert_eq!(detect_format(Path::new("x.markdown")), Some(BookFormat::Md));
    }
    #[test]
    fn c_drive_detection_handles_verbatim_paths() {
        assert!(on_c_drive(Path::new("C:\\Users\\user")));
        assert!(on_c_drive(Path::new("\\\\?\\c:\\Users\\user")));
        assert!(!on_c_drive(Path::new("D:\\Documents\\folio")));
    }
}
