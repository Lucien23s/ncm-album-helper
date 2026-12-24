# 网易云音乐专辑上传助手

运行在 Edge / Chrome 浏览器中的油猴脚本（Tampermonkey / Violentmonkey），辅助完成多平台首版资料检索、本地无损匹配、1:1 封面规范化与网页表单自动填写。

> 🛡️ **安全承诺**：所有操作均停留在「提交审核」按钮之前，自动帮你勾选《网易云音乐内容发布需知》，最终由你人工核对封面、艺人、曲目无误后再手动点击提交。

---

## 一键安装

1. 在浏览器中安装扩展 **[篡改猴 (Tampermonkey)](https://www.tampermonkey.net/)**（Edge / Chrome 扩展商店均可免费安装，Edge 请确保在扩展详情页开启“允许运行用户脚本 / 开发者模式”）。
2. 点击下方链接一键安装脚本（以后有更新也会自动检测更新）：

👉 **[点击一键安装 `ncm-album-upload-helper.user.js`（专辑上传助手）](https://raw.githubusercontent.com/Lucien23s/ncm-album-upload-helper/main/ncm-album-upload-helper.user.js)**

👉 **[点击一键安装 `ncm-resource-checker.user.js`（独立版：网易云资源检测，支持 Discogs / RYM / Bandcamp / Spotify / AOTY，支持收藏/关注/加歌单与直连桌面客户端播放）](https://raw.githubusercontent.com/Lucien23s/ncm-album-upload-helper/main/ncm-resource-checker.user.js)**

👉 **[点击一键安装 `ncm-source-switcher.user.js`（独立版：网易云自动换源与百科批量修改助手，在专辑资料修改页一站式批量换源与跨页自动填表）](https://raw.githubusercontent.com/Lucien23s/ncm-album-upload-helper/main/ncm-source-switcher.user.js)**

3. 在你日常浏览器打开网易云音乐新专辑上传页（从任意歌手页点「添加专辑」进入，或直接打开下方链接；若网址缺少 `?artistId=`，脚本会自动补全以避免提交报 400）：
   `https://music.163.com/#/wiki/add-album?artistId=104700`
4. 点击页面右下角红色悬浮按钮 **`🎵 专辑上传助手`** 即可打开全功能工作台！

---

## 首次使用建议（10 秒配置）

打开工作台后，点击右上角 **`⚙️ 设置与记忆库`**：
- **Discogs Personal Access Token**（可选）：不填也能正常查询（匿名额度 25 次/分钟）；在 [Discogs 开发者设置](https://www.discogs.com/settings/developers) 生成 Token 粘贴后限流提升至 60 次/分钟，连续查多张专辑更稳。
- **默认曲风 / 默认语种 / 默认曲目名格式**：按个人习惯保存（默认：`电子`、`纯音乐`、`① Discogs 规范`）。
- **资料源优先级排序**：默认 `Discogs > Bandcamp > Spotify > YouTube Music > Apple Music > MusicBrainz`，可在设置里一键上下调整顺序。
- **Spotify Client ID / Secret**（可选）：不填也可通过直链（及 MusicBrainz 关联链接）零密钥解析完整曲目、发行日期、厂牌与封面；填写后额外支持 Spotify 关键词自动检索。

> 所有设置与「艺人别名 → 网易云 ID」记忆库均保存在油猴本地存储中，不会上传到任何第三方服务器。

---

## 核心功能一览

- **① 六大平台首版查资料 + 通用直链解析**
  - 并发检索 **Discogs（自动锁定 Master `main_release` 首版）**、**Bandcamp（官方移动 API，兼容自定义域名与相关性过滤）**、**Spotify**、**YouTube Music（零密钥、1400px 封面+完整曲目）**、**Apple Music（零密钥、自动跨 US/JP/CN/GB/DE 全区服聚合+1500px 封面）**、**MusicBrainz（全局节流 + `Retry-After` 自动重试 5 次 + 关联链接发现）**，并提供各平台实时状态胶囊与**单平台一键重试**，以及 Bandcamp / YouTube Music / Apple Music / RateYourMusic 人工核对入口。
  - 支持直接粘贴 Discogs (`/release` & `/master`)、Bandcamp (`/album` & `/track`)、Spotify (`/album`)、YouTube Music (`playlist?list=OLAK5uy_...` & `/browse/MPREb_...`)、Apple Music (`music.apple.com/.../album/...`)、MusicBrainz (`/release` & `/release-group`) 链接解析补充。
  - **智能发行日期推算**：锁定首版年份，当首版已包含月份时直接采用（缺日补 `01`）；仅当首版只有年份时，才按设置中的资料源优先级（默认 `Bandcamp > Spotify > YouTube Music > Apple Music > MusicBrainz`）补全同年份月/日（忽略不同年份再版，并自动避开 Spotify / Apple Music 常见的 `YYYY-01-01` 默认占位日期），仍缺失项默认补 `01`。
  - **可自定义资料源优先级**：默认按 `Discogs > Bandcamp > Spotify > YouTube Music > Apple Music > MusicBrainz` 排序（决定默认首版、日期补全顺序与资料来源链接优选），支持在 `⚙️ 设置与记忆库` 中随时上下调整并一键恢复默认；每个候选源字段均支持独立 `用` 按钮（点链接右侧 `追加` 会在资料来源末尾另起一行追加而不覆盖已有链接，曲目数仅作参考展示）或整行 `全选用`；无厂牌自动规范化为 `No Label`（并提供一键设为 `No Label`）。
- **② 本地音频文件夹直选、无损与 500MB 硬限校验、格式规范化**
  - 支持直接导入本地专辑文件夹，自动读取 FLAC / WAV 时长、曲目/艺人标签、分碟号与内嵌封面，并校验无损格式（`.flac` / `.wav`）。
  - **单音频 500MB 强限制**：导入及匹配时自动检测超过网易云 500MB 上限的单首音频并高亮提示剪切；最终填表前若仍有超限音频将弹窗硬拦截，禁止执行自动填表。
  - 悬停查看整体匹配度与每首单曲未达 100% 的原因明细。
  - **4 种格式规范化规则**（专辑名与曲目名各自独立支持，均可一键恢复原始名称；支持在 `⚙️ 设置` 中配置自定义全大写词表）：
    1. `① 所有单词首字母大写+保留部分全大写规则（Discogs规范）`（自动保留纯辅音缩写 `DJ/FFM/SCP`、罗马数字、点分隔缩写、合成器/型号编码 `TB-303/DX7`、混合大小写原文缩写及自定义全大写词表）
    2. `② 部分单词首字母大写（RYM规范）`
    3. `③ 全部小写`
    4. `④ 全部大写`
- **③ 1:1 封面智能规范化**
  - 自动汇聚各平台网络封面 + 本地文件夹图片 + FLAC 内嵌封面，支持原图放大预览与分辨率提醒（`< 600×600` 提示/自动放大）。
  - 根据长宽比与边缘亮度自动推荐 `拉伸 1:1`、`黑底填充` 或 `白底填充`，支持 4 模式实时切换。
- **④ 全量分页网易云艺人 ID 精准绑定 & VA 合集锁定**
  - 添加艺人前先检索核对，支持全量分页、页码直跳、完全同名置顶、代表作与主页直达链接，绑定后自动写入本地记忆库。
  - 勾选 **Various Artists 专辑** 自动锁定为网易云标准 `Various Artists (ID: 104700)`，单曲独立配置各自艺人。
  - 填表前自动扫描未关联 ID 的艺人并弹窗提醒。
- **⑤ 网页内自动填表**
  - 直接在你日常已登录的网易云上传页中按序填写基础信息（含自动选择语种、发行时间）→ 注入 1:1 封面并自动确认裁剪弹窗 → 自动点击 `添加光盘` 并逐首上传音频 → 批量打开单曲编辑修正标准歌名（及 VA / 自定义单曲艺人、语种、曲风）→ 填写资料来源与备注 → 自动勾选《网易云音乐内容发布需知》→ 提示音提醒人工核对提交。
