//! 命令行程序，安装为 `<安装目录>\bin\ai-image-playground.exe`，见 `cli::command`
fn main() -> std::process::ExitCode {
    ai_image_playground_lib::run_cli()
}
