# dsh-vision-sentinel

**DeepSeek Harness 的纯本地像素视觉工具集——专为有原生视觉的 Agent 打造。**

你的模型本来就能"看"（原生多模态），这个插件补上"看"之后"干准活"的那一段：像素级裁切、测量、取色、对比、矢量化、本地 OCR、截图工具链。

- **无模型链**：不调用任何视觉模型，15 个工具全部本地执行（sharp / VTracer / tesseract.js / 系统 Chrome）
- **无路由、无开关门槛、无云调用**：装上即常驻，贴图即用；不需要 Python，不需要 API Key
- **压缩检测联动**：`read_image` 读大图被管线降采样时，自动在上下文附上原图真尺寸提示，Agent 不会拿压缩视图的尺寸当原图坐标基准

## 工具

### 本插件原创

| 工具 | 作用 |
|---|---|
| `vision_measure` | 扫描图像中的均匀空白带，精确报出像素范围——量 UI 空隙、间距、留白 |
| `vision_crop_ratio` | 按 0..1 分数坐标从**原图**裁切；视图被压缩时坐标也无损映射回原图像素 |
| `vision_image_info` | 取图片真身尺寸（本地文件或会话附件），压缩判定与坐标工作的对照基准 |

### 自 dsh-vision-router 拆出的纯本地工具

| 工具 | 作用 |
|---|---|
| `vision_crop` | 按原图像素框裁剪放大 |
| `vision_colors` | 主色提取（十六进制 + 占比） |
| `vision_pixel_diff` | 逐像素对比：差异率 + 最差 8×8 网格区域 + 红色热力图 |
| `vision_extract_foreground` | 纯色背景洪泛抠图 → 透明 PNG |
| `vision_read_pixels` | 按原图坐标读精确解码 RGBA 采样值 |
| `vision_materialize` | 把图片复制成工作区内内容寻址的稳定文件 |
| `vision_present` | 把生成的图片发布回聊天给你看（宿主原生预览） |
| `vision_trace` | 图标/logo 矢量化为 SVG（VTracer） |
| `vision_html_screenshot` | 本地 HTML 无头浏览器截图 |
| `vision_screenshot` | 桌面截屏（隐私敏感，默认关，见下方开关） |
| `vision_ocr` | 文字转写（本地 tesseract，中英混排） |
| `vision_long_screenshot_ocr` | 长截图分片转写，拼接为有序 Markdown |

## 安装

```sh
# npm 渠道
dsh plugin --profile desktop add dsh-vision-sentinel

# 或 GitHub 渠道
dsh plugin --profile desktop add github:reinlink/dsh-vision-sentinel
```

> ⚠️ **前置**：本插件的工具与 [dsh-vision-router](https://github.com/ysr666/dsh-vision-router) 同名（`vision_*` 系列），**两者不能同时启用**。装之前请先禁用或卸载 router。装完**重启 DSH** 生效。

## 使用

装好后工具直接可用，无需任何开关。常用示例：

```text
vision_image_info   image="大图.png"                      # 先拿原图真尺寸
vision_measure      image="ui.png" region="270,0,623,723" # 量空白带（暗色 UI 建议 tolerance 10-12）
vision_crop_ratio   image="ui.png" region=[0.42,0.6,0.97,0.66]  # 比例裁切（压缩视图安全）
vision_crop         image="ui.png" region="100,200,300,400"     # 原图像素框裁切
vision_ocr          image="截图.png"                      # 本地 OCR（chi_sim+eng）
vision_pixel_diff   original="ref.png" rebuilt="shot.png"       # 实现 vs 参考对比
vision_trace        image="icon.png"                      # 转 SVG
vision_present      image="产物.png"                      # 发布回聊天
```

**压缩检测**：宿主管线可能把超限大图降采样后再交给模型。本插件会在每次 `read_image` 成功后自动附加一条提示（原图真尺寸）。提示尺寸与你实际看到的画面不符 = 拿到的是压缩视图——此时用 `vision_crop_ratio` 定位、`vision_measure` / `vision_read_pixels` 测量（都直接读文件，不受压缩影响）。超大图（>6400 万像素）`read_image` 会拒收，同样走比例裁切工作流。

**桌面截屏开关**：输入框左侧有一个 👁 胶囊按钮（开：「让我来看看你的屏幕」/ 关：「可恶！竟然不许看嘛」），点击即时切换、无需重启。`vision_screenshot` 工具默认注册但受隐私门控：按钮开启、配置 `desktopScreenshot: true`、或会话跑在默认白名单提供商（`screenshotDefaultProviders`，默认 `["local"]`）上时才会真正截屏。

### 配置（cordis.patch.yml）

```yaml
- id: vision-sentinel
  name: dsh-vision-sentinel
  config:
    artifactsDir: .dsh-vision-sentinel/artifacts   # 产物目录（工作区相对）
    ocrLang: chi_sim+eng                        # OCR 语言包
    desktopScreenshot: false                    # 桌面截屏配置默认值
    screenshotDefaultProviders: ["local"]       # 截屏默认开启的提供商白名单
```

## 已知限制

- 与 dsh-vision-router 工具同名，不能共存
- `read_image` 有 6400 万像素解码保护线，超大的图请直接用比例裁切工作流
- `vision_ocr` 走 tesseract：深色小字 UI 截图的识别质量有限
- `vision_screenshot` 平台支持：Windows（虚拟屏幕）/ macOS（screencapture）；Linux 需自装 ImageMagick `import` 或 `scrot`
- 在当前桌面版 DSH 上实测；更老的 Host 版本未验证（不支持 `tools/post-execute` 事件时压缩提示静默失效，其余工具不受影响）

## 致谢

本插件的 `vision_crop`、`vision_colors`、`vision_pixel_diff`、`vision_extract_foreground`、`vision_read_pixels`、`vision_materialize`、`vision_present`、`vision_trace`、`vision_html_screenshot`、`vision_screenshot`、`vision_ocr`、`vision_long_screenshot_ocr` 系列工具源自 [dsh-vision-router](https://github.com/ysr666/dsh-vision-router)（作者 [ysr666](https://github.com/ysr666)）：本插件剥离其模型路由与会话策略层，保留并重写了其中的纯本地工具层。你的工具实属好用，但你的路由貌似不太想我用原生视觉——@reinlink

## 许可

MIT
