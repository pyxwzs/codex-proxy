# codex-proxy 中文使用指南

[English](README.md) · [GitHub 镜像发布与 Linux 部署](DOCKER.md) · [接口协议](PROTOCOL.md)

## 项目来源与改进

本版本基于 [mehdic/codex-proxy](https://github.com/mehdic/codex-proxy) 的提交 [`da828da`](https://github.com/mehdic/codex-proxy/commit/da828dafa0bb98a932e022edb608e6b35f0a8d9b) 开发。感谢 mehdic 和原项目贡献者提供的 Codex CLI 集成与 OpenAI 兼容接口。本版本沿用 [MIT 许可证](LICENSE)，保留原项目版权声明。

在原项目基础上，本版本增加了模型目录自动获取与缓存、代理 API 密钥验证、Docker Compose 部署、GitHub Actions 多架构镜像发布和中文文档。

## 工作原理

codex-proxy 把支持 OpenAI 接口的客户端连接到本机或服务器上的 Codex CLI。客户端向代理发送请求，代理通过 `codex app-server` 调用已登录的 Codex 账号。运行时无需打开 Codex 桌面应用。请求会使用该账号的额度，模型权限也由账号决定。

| 你想做什么 | 从哪里开始 |
| --- | --- |
| 在自己的电脑上试用 | [本地运行](#本地运行) |
| 把项目上传到 GitHub，在 Linux 上长期运行 | [Docker 部署](#docker-部署) |
| 已有运行中的代理，想接入 Cherry Studio 等客户端 | [连接客户端](#连接客户端) |

## 本地运行

准备 Node.js 20 或更高版本。在项目根目录打开 PowerShell 或终端，执行以下命令。已安装并登录 Codex CLI 的用户可跳过前两行。

```sh
npm install -g @openai/codex
codex login
codex login status
npm ci
npm run build
npm start
```

看到 `codex-proxy listening on http://127.0.0.1:3466` 后，保持终端运行。另开终端检查服务，Windows 上可使用 `curl.exe`。

```sh
curl http://127.0.0.1:3466/health
curl http://127.0.0.1:3466/v1/models
```

以上示例假设本地未启用密钥。按 Ctrl+C 停止服务。源码和依赖未变时，下次只需在同一目录执行 `npm start`。

## Docker 部署

1. 把解压后的项目文件推送到自己的 GitHub 仓库，确认包含 [Dockerfile](Dockerfile) 和 [构建工作流](.github/workflows/docker.yml)。
2. 在 GitHub 的 **Actions → Publish Docker image** 查看构建结果。推送到 `main` 或 `master` 会触发测试和构建，成功后镜像发布到 `ghcr.io/用户名/仓库名:latest`。镜像地址使用小写，支持 Linux AMD64 和 ARM64。
3. 将 [compose.yaml](compose.yaml) 放到服务器的独立目录。按[首次部署步骤](DOCKER.md#linux-首次部署)生成 `.env`、拉取镜像并登录 Codex。镜像内已安装 Node.js 和 Codex CLI。

配置好 `.env` 后，在服务器的部署目录执行以下命令。私有镜像需要先登录 GHCR。

```bash
docker compose pull
docker compose run --rm proxy codex login --device-auth
docker compose up -d
docker compose ps
```

按终端提示在浏览器完成授权。登录信息保存在 `codex-data` 卷中。更新镜像时保留原部署目录和数据卷，避免执行会删除卷的 `docker compose down -v`。

### 三种凭据分别用在哪里

| 凭据 | 用途 | 使用位置 |
| --- | --- | --- |
| GHCR 访问令牌 | 拉取私有镜像 | 服务器执行 `docker login ghcr.io` 时输入 |
| Codex 登录凭据 | 授权代理调用 Codex | 由 CLI 登录流程管理，保存在数据卷中 |
| `CODEX_PROXY_API_KEY` | 验证客户端请求 | 服务器的 `.env` 和客户端的 API Key 字段 |

不要把 `.env` 或 Codex 登录文件上传到 GitHub。代理可以调用 Codex 工具，只向可信用户提供密钥。

## 连接客户端

选择 **OpenAI 兼容** 类型，按部署位置填写 Base URL。

| 场景 | Base URL |
| --- | --- |
| 客户端和代理在同一台机器 | `http://127.0.0.1:3466/v1` |
| 通过下方 SSH 隧道连接远程服务器 | `http://127.0.0.1:3470/v1` |

Compose 默认只在服务器本机开放端口。远程使用时，在**客户端电脑**执行以下命令，替换用户名和服务器地址，并保持 SSH 连接。

```sh
ssh -N -L 3470:127.0.0.1:3466 user@server
```

在客户端的 API Key 字段填写代理密钥原文，无需添加 `Bearer`。仅当本地代理未设置密钥且客户端要求必填时，才可用 `sk-local` 占位。点击获取模型并选择一个账号支持的模型。

### 验证真实对话

以下 Bash 示例适用于使用配套 Compose 配置的服务器。在 `compose.yaml` 所在目录执行。最后一条请求会使用少量 Codex 额度。

```bash
KEY=$(sed -n 's/^CODEX_PROXY_API_KEY=//p' .env)
BASE=http://127.0.0.1:3466
curl -sS -H "Authorization: Bearer $KEY" "$BASE/v1/models"
curl -sS "$BASE/v1/chat/completions" \
  -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"请只回答 37 加 45 的结果。"}]}'
unset KEY
```

检查返回的 `choices[0].message.content` 是否为 `82`。示例省略了模型名，用于验证代理默认模型。需要指定模型时，在请求 JSON 顶层加入 `"model":"模型ID"`。

## 接口与模型

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/health` | 检查代理进程，不发起模型对话 |
| GET | `/healthz/deep` | 通过 Codex 验证模型调用，可能消耗额度 |
| GET | `/v1/models` 或 `/models` | 获取 Codex 模型目录 |
| POST | `/v1/chat/completions` | Chat Completions 对话 |
| POST | `/v1/responses` | Responses 请求 |

两个对话接口都支持流式输出。代理只实现了部分 OpenAI 接口，具体支持范围见[英文说明](README.md)。

模型目录由 Codex 的 `model/list` 提供。首次访问时查询，缓存 5 分钟，到期后的下一次访问触发刷新。查询失败时沿用上次成功的目录，首次失败时只返回默认模型。15 秒后可再次请求刷新。**目录里出现某个模型不代表当前账号一定有调用权限。**

## 常用配置

| 变量 | 默认值或用途 |
| --- | --- |
| `CODEX_PROXY_IMAGE` | Compose 拉取的完整镜像地址 |
| `CODEX_PROXY_API_KEY` | 本地回环监听时可选，配套 Compose 部署必填 |
| `CODEX_PROXY_DEFAULT_MODEL` | 省略模型名时使用 `gpt-6.3-astra` |
| `CODEX_PROXY_HOST` | 源码运行时为 `127.0.0.1`，容器内部为 `0.0.0.0` |
| `CODEX_PROXY_PORT` | 默认 `3466`。使用 Compose 时建议只调整端口映射左侧的宿主机端口 |

Compose 从 `.env` 读取镜像地址、密钥和默认模型。修改后执行 `docker compose up -d`。直接运行 `npm start` 时，请在启动前设置进程环境变量。例如在 PowerShell 中用 `$env:CODEX_PROXY_DEFAULT_MODEL = "gpt-6.3-astra"`。启用密钥后，健康检查和模型列表也需要带上认证头。

## 更新与排错

GitHub 发布新镜像后，在服务器原部署目录运行 `docker compose pull && docker compose up -d`。查看最近的日志可用 `docker compose logs --tail=80 proxy`。

| 现象 | 检查方法 |
| --- | --- |
| 返回 401 | 核对客户端 API Key 与服务器密钥。用浏览器直接访问受保护接口通常不会携带认证头 |
| 健康检查正常，对话失败 | 执行 `docker compose exec proxy codex login status`，再换一个账号支持的模型测试 |
| 模型列表只有一个或没有更新 | 检查登录状态和代理日志，等缓存到期后再次获取 |
| 远程客户端连接失败 | 先在服务器验证 3466 端口，再确认本地 SSH 隧道仍在运行，客户端使用 3470 端口 |
| Windows 提示找不到 node | 在同一个终端执行 `where.exe node` 和 `node -v`，修正 PATH 后重新打开终端 |

本项目采用 [MIT 许可证](LICENSE)。
