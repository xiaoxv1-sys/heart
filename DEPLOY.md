# 部署指南 · 让别人用链接打开

这个项目是**纯静态站点**（HTML + CSS + ES Module + 本地 vendor），没有后端、没有构建步骤，所以任何静态托管都能直接跑。下面两条路，按需要选一条。

先确认一个前提：**必须通过 `https://` 或 `localhost` 访问**，否则浏览器不会给摄像头权限，手势功能会不可用（其余交互不受影响）。下面两种方案都是 HTTPS，所以手势可用。

---

## 方案 A：Netlify Drop（最快，1 分钟，不用命令行）

1. 打开 <https://app.netlify.com/drop>
2. 把 `heart` 文件夹整个拖进页面（或拖 `heartbeat-site.zip`）
3. 等 10 秒左右，页面会给出一个 `https://xxxx-yyyy.netlify.app` 链接，**这个链接立刻就能发给别人**
4. 想长期保留 / 改名字：点页面上的 `Sign up` 用邮箱或 GitHub 登录，站点会挂到你账号下（免费额度足够）

- 优点：不用装任何东西、不用 git、不用服务器一直开着
- 缺点：以后改内容要重新拖一次（或用 Netlify CLI 关联）

---

## 方案 B：GitHub Pages（免费、永久、可版本管理）

### B1. 建仓库并推送

先在 <https://github.com/new> 建一个**空的公开仓库**，名字随意，比如 `heartbeat`（不要勾选 README / .gitignore，保持空仓库）。

这个目录**已经初始化好 git 并做完了第一次提交**，所以你只需要：

```bash
cd heart

# 把下面的 xiaoxv1-sys 换成你的 GitHub 用户名，heartbeat 换成你建的仓库名
git remote add origin https://github.com/xiaoxv1-sys/heartbeat.git
git push -u origin main
```

推送时会要求认证。密码不能用账号密码，要用 **Personal Access Token**：<https://github.com/settings/tokens> → `Generate new token (classic)` → 勾 `repo` → 生成后复制，粘贴到密码那一步。或者用 GitHub Desktop / VS Code 推送也行。

### B2. 打开 Pages

仓库页 → `Settings` → 左侧 `Pages` → `Build and deployment`：

- Source 选 `Deploy from a branch`
- Branch 选 `main`，目录选 `/ (root)`
- 点 `Save`

等 1–2 分钟，链接就是：

```
https://xiaoxv1-sys.github.io/heartbeat/
```

以后每次 `git push`，Pages 会自动重新部署。

> 仓库里已经放了 `.nojekyll`，所以不用担心 Jekyll 忽略某些文件；所有资源都是相对路径，部署在 `/heartbeat/` 这种子目录下也能正常工作（已实测）。

---

## 方案 C：已经有服务器 / 自己的域名

把 `heart/` 里的文件直接传到任意静态目录即可，例如：

```bash
# 服务器上
scp -r heart/* user@your-host:/var/www/heartbeat/
```

只要保证目录里有 `index.html`、`js/`、`css/`、`vendor/` 即可。Nginx / Apache / 对象存储（OSS、COS、S3）+ CDN 都行。

---

## 部署后自检清单

| 检查项 | 期望 |
| --- | --- |
| 打开链接 | 出现爱心粒子，控制台无 404 |
| 右下角状态 | `60 FPS · 16,000` 左右（按设备档位不同） |
| 快捷键 `2` / `3` | 切到星云 / 漩涡动画正常 |
| 点相机图标 | 浏览器弹出摄像头授权（HTTPS 下才会弹） |
| 手机打开 | 面板默认收起，爱心完整入镜 |

如果页面空白：按 F12 看 Console，最常见的原因是**用了 `file://` 直接打开**（ES Module 会被 CORS 拦），必须走 http/https。

---

## 关于手势模型

`vendor/mediapipe/` 里已经带了 MediaPipe 的 JS bundle 与 WASM（18MB），但**手势模型文件 `hand_landmarker.task`（约 7.5MB）没有内置**，默认从 Google 的 CDN 拉取。

- 对公网访问者：CDN 通常可直连，手势能正常工作。
- 想完全自包含（内网部署 / 不想依赖 Google）：把 `hand_landmarker.task` 下载后放到 `vendor/mediapipe/hand_landmarker.task`，`js/gestures.js` 会**优先读本地文件**，读不到才回落 CDN。

下载地址（浏览器或 curl 均可）：

```
https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
```

> 注意：本项目开发所在网络访问 `storage.googleapis.com` 被重置，所以当时没有把模型一起打包；你自己的网络/部署环境如果可访问，建议连同模型一起提交，部署体积从 22MB 变成约 30MB。
