# 字幕鸭跨应用调用协议 v1

播放器、文件管理器和脚本可以通过系统的“打开 URL”接口唤起字幕鸭，并预填本地文件。用户在字幕鸭里确认输入，再点击“开始翻译”或“开始软合并”。结果保存在本机，v1 没有完成回调。

| 要做什么 | URI |
| --- | --- |
| 打开字幕翻译 | `subtitle-duck://v1/translate` |
| 预填 SRT 和目标语言 | `subtitle-duck://v1/translate?file=<编码后的字幕路径>&target=en` |
| 打开视字合并 | `subtitle-duck://v1/merge` |
| 传入视频，查找同名字幕 | `subtitle-duck://v1/merge?video=<编码后的视频路径>` |
| 指定视频和字幕 | `subtitle-duck://v1/merge?video=<编码后的视频路径>&subtitle=<编码后的字幕路径>` |

## 安装与首次检查

- **Windows**：安装包含该协议的安装版。安装程序为当前用户注册 `subtitle-duck`，调用时打开一个字幕鸭窗口。可在 PowerShell 运行 `Start-Process 'subtitle-duck://v1/translate'` 检查注册。
- **macOS**：将包含该协议的字幕鸭放入“应用程序”。在终端运行 `open 'subtitle-duck://v1/translate'`，应进入字幕翻译页。项目已配置 macOS URL Scheme 和打开事件，系统唤起仍待 Mac 实机验证。

## 参数

| 动作 | 参数 | 接受的值与省略行为 |
| --- | --- | --- |
| `translate` | `file` | 本机 `.srt` 文件的绝对路径。可省略，稍后在翻译页选择。 |
| `translate` | `target` | `zh-CN` 中文、`en` 英语、`ja` 日语、`ko` 韩语。省略时沿用当前选择，新窗口默认为中文。 |
| `merge` | `video` | 本机视频的绝对路径。支持 MP4、MKV、AVI、MOV、WMV、M4V、TS、WebM。省略全部参数时只打开合并页。 |
| `merge` | `subtitle` | 随 `video` 一起传入的 SRT、ASS 或 SSA 文件绝对路径，可以与视频位于不同目录。 |

Windows 使用盘符路径，macOS 使用以 `/` 开头的路径。参数名和动作使用表中拼写，每个参数最多出现一次。将原始路径按 UTF-8 编码为查询参数值一次，尤其注意文件名里的空格、`+`、`&`、`#` 和 `%`。未知参数、重复参数、相对路径或不支持的格式会使整条请求失效。

### 同名字幕如何选择

只传 `video` 时，字幕鸭在视频所在目录匹配去掉最后一个扩展名的完整文件名。例如 `第 1 集.1080p.mp4` 会匹配 `第 1 集.1080p.srt`，字幕带语言后缀时（如 `第 1 集.1080p.zh.srt`）可用 `subtitle` 指定。多个格式同时命中时依次优先 SRT、ASS、SSA。找不到匹配时视频保留在页面上，可以手动选择字幕。显式传入 `subtitle` 时直接使用该文件。

## Windows 示例（PowerShell）

```powershell
$file = [Uri]::EscapeDataString('D:\字幕\第 1 集.srt')
Start-Process "subtitle-duck://v1/translate?file=$file&target=en"

$video = [Uri]::EscapeDataString('D:\视频\第 1 集.mp4')
Start-Process "subtitle-duck://v1/merge?video=$video"

$subtitle = [Uri]::EscapeDataString('D:\字幕\第 1 集.zh.ass')
Start-Process "subtitle-duck://v1/merge?video=$video&subtitle=$subtitle"
```

## macOS 示例（终端）

以下示例使用 `/Users/me/Movies/Episode 1` 下的路径前缀。将 `me` 和示例文件名替换为实际值。单引号可防止 shell 拆分含 `&` 的链接。

```sh
open 'subtitle-duck://v1/translate?file=%2FUsers%2Fme%2FMovies%2FEpisode%201.srt&target=ja'
open 'subtitle-duck://v1/merge?video=%2FUsers%2Fme%2FMovies%2FEpisode%201.mp4'
open 'subtitle-duck://v1/merge?video=%2FUsers%2Fme%2FMovies%2FEpisode%201.mp4&subtitle=%2FUsers%2Fme%2FMovies%2FEpisode%201.zh.ass'
```

## 在软件中构造 URI

例如在 JavaScript 中，把原始路径交给 `URLSearchParams`，再将生成的 URI 传给宿主的系统打开接口：

```js
function mergeShortcut(videoPath, subtitlePath) {
  const params = new URLSearchParams({ video: videoPath });
  if (subtitlePath) params.set("subtitle", subtitlePath);
  return `subtitle-duck://v1/merge?${params}`;
}
```

如果系统提示没有应用可打开链接，先用上面的无参数命令检查安装和注册。如果窗口能打开但没有预填文件，检查动作、参数名和编码，尤其是重复编码后的 `%252F` 或 `%255C`。
