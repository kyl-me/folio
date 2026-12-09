use crate::{error::AppError, models::*};
use futures_util::StreamExt;
use std::{collections::HashMap, sync::Mutex, time::Duration};
use tauri::ipc::Channel;
use tokio::sync::oneshot;

pub struct HttpProxy {
    client: reqwest::Client,
    cancellations: Mutex<HashMap<String,Option<oneshot::Sender<()>>>>,
}
impl HttpProxy {
    pub fn new() -> Result<Self,AppError> {
        Ok(Self { client: reqwest::Client::builder().build()?, cancellations: Mutex::new(HashMap::new()) })
    }
    fn request(&self, request: &HttpProxyRequest) -> Result<reqwest::RequestBuilder,AppError> {
        let method = match request.method { HttpMethod::Get => reqwest::Method::GET,HttpMethod::Post => reqwest::Method::POST,
            HttpMethod::Put => reqwest::Method::PUT,HttpMethod::Delete => reqwest::Method::DELETE };
        let mut builder = self.client.request(method,&request.url).timeout(Duration::from_secs(request.timeout_secs.unwrap_or(120).max(1)));
        for (key,value) in &request.headers {
            let name = reqwest::header::HeaderName::from_bytes(key.as_bytes()).map_err(|error| AppError::Message(error.to_string()))?;
            let value = reqwest::header::HeaderValue::from_str(value).map_err(|error| AppError::Message(error.to_string()))?;
            builder = builder.header(name,value);
        }
        if let Some(body) = &request.body { builder = builder.body(body.clone()); }
        Ok(builder)
    }
    fn register(&self, request_id: Option<&str>) -> Result<(CancellationGuard<'_>,oneshot::Receiver<()>),AppError> {
        let id = request_id.map(str::to_owned).unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        let (sender,receiver) = oneshot::channel();
        let mut cancellations = self.cancellations.lock().map_err(|_| AppError::Message("请求锁已损坏".into()))?;
        if cancellations.contains_key(&id) { return Err(AppError::Message("请求标识正在使用中".into())); }
        cancellations.insert(id.clone(),Some(sender));
        Ok((CancellationGuard { proxy: self,id },receiver))
    }
    pub fn cancel(&self, request_id: &str) -> Result<(),AppError> {
        // Keep the entry until its request finishes, so a reused ID cannot be removed
        // by the previous request's cleanup guard.
        let mut cancellations = self.cancellations.lock().map_err(|_| AppError::Message("请求锁已损坏".into()))?;
        if let Some(sender) = cancellations.get_mut(request_id).and_then(Option::take) { let _ = sender.send(()); }
        Ok(())
    }
    pub async fn execute(&self, request: HttpProxyRequest) -> Result<HttpProxyResponse,AppError> {
        let builder = self.request(&request)?;
        let (_guard,mut cancelled) = self.register(request.request_id.as_deref())?;
        tokio::select! {
            _ = &mut cancelled => Err(AppError::Message("请求已取消".into())),
            result = async {
                let response = builder.send().await?;
                let status = response.status().as_u16();
                let headers = response.headers().iter().map(|(name,value)| (name.as_str().to_owned(),String::from_utf8_lossy(value.as_bytes()).into_owned())).collect();
                let body = response.text().await?;
                Ok(HttpProxyResponse { status,headers,body })
            } => result,
        }
    }
    pub async fn stream(&self, request: HttpProxyRequest, channel: Channel<HttpStreamEvent>) -> Result<(),AppError> {
        let result = self.stream_inner(request,&channel).await;
        if let Err(error) = &result { let _ = channel.send(HttpStreamEvent::Error { message: error.to_string() }); }
        result
    }
    async fn stream_inner(&self, request: HttpProxyRequest, channel: &Channel<HttpStreamEvent>) -> Result<(),AppError> {
        let builder = self.request(&request)?;
        let (_guard,mut cancelled) = self.register(request.request_id.as_deref())?;
        let response = tokio::select! {
            _ = &mut cancelled => return Err(AppError::Message("请求已取消".into())),
            response = builder.send() => response?,
        };
        let status = response.status();
        send(channel,HttpStreamEvent::Headers { status: status.as_u16() })?;
        if !status.is_success() {
            let body = response.text().await?;
            return Err(AppError::Message(format!("HTTP {}: {}",status.as_u16(),body)));
        }
        let mut stream = response.bytes_stream();
        let mut decoder = Utf8StreamDecoder::default();
        loop {
            let next = tokio::select! {
                _ = &mut cancelled => return Err(AppError::Message("请求已取消".into())),
                next = stream.next() => next,
            };
            match next {
                Some(bytes) => {
                    let data = decoder.push(&bytes?);
                    if !data.is_empty() { send(channel,HttpStreamEvent::Chunk { data })?; }
                },None => break,
            }
        }
        let tail = decoder.finish();
        if !tail.is_empty() { send(channel,HttpStreamEvent::Chunk { data: tail })?; }
        send(channel,HttpStreamEvent::Done)
    }
}
struct CancellationGuard<'a> { proxy: &'a HttpProxy, id: String }
impl Drop for CancellationGuard<'_> {
    fn drop(&mut self) { if let Ok(mut map) = self.proxy.cancellations.lock() { map.remove(&self.id); } }
}
fn send(channel: &Channel<HttpStreamEvent>, event: HttpStreamEvent) -> Result<(),AppError> {
    channel.send(event).map_err(|error| AppError::Message(error.to_string()))
}
#[derive(Default)]
struct Utf8StreamDecoder { pending: Vec<u8> }
impl Utf8StreamDecoder {
    fn push(&mut self, bytes: &[u8]) -> String {
        self.pending.extend_from_slice(bytes);
        let mut output = String::new(); let mut consumed = 0;
        while consumed < self.pending.len() {
            match std::str::from_utf8(&self.pending[consumed..]) {
                Ok(text) => { output.push_str(text); consumed = self.pending.len(); },
                Err(error) => {
                    let valid_end = consumed+error.valid_up_to();
                    if let Ok(valid) = std::str::from_utf8(&self.pending[consumed..valid_end]) { output.push_str(valid); }
                    consumed = valid_end;
                    if let Some(length) = error.error_len() { output.push('\u{fffd}'); consumed += length; } else { break; }
                },
            }
        }
        self.pending.drain(..consumed);
        output
    }
    fn finish(self) -> String { String::from_utf8_lossy(&self.pending).into_owned() }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn streaming_utf8_preserves_split_cjk_and_emoji() {
        let expected = "你好，Folio 📚";
        let mut decoder = Utf8StreamDecoder::default(); let mut actual = String::new();
        for byte in expected.as_bytes() { actual.push_str(&decoder.push(&[*byte])); }
        actual.push_str(&decoder.finish()); assert_eq!(actual,expected);
    }
}
