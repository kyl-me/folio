use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("数据库错误：{0}")]
    Database(#[from] rusqlite::Error),
    #[error("文件错误：{0}")]
    Io(#[from] std::io::Error),
    #[error("JSON 错误：{0}")]
    Json(#[from] serde_json::Error),
    #[error("网络错误：{0}")]
    Http(#[from] reqwest::Error),
    #[error("压缩文件错误：{0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("图片错误：{0}")]
    Image(#[from] image::ImageError),
    #[error("Base64 错误：{0}")]
    Base64(#[from] base64::DecodeError),
    #[error("{0}")]
    Message(String),
}
impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}
impl AppError {
    pub fn not_found(entity: &str) -> Self { Self::Message(format!("未找到{entity}")) }
}
