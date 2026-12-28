# GitHub 自动构建与 Linux 部署

## 发布镜像

在自己的 GitHub 账号下创建空仓库。解压源码包，在包含 Dockerfile 的目录中运行以下命令。替换示例仓库地址。只在新解压的目录执行，避免推送到原作者仓库。

```bash
git init -b main
git add .
git commit -m "Build codex-proxy image"
git remote add origin https://github.com/OWNER/REPO.git
git push -u origin main
```

如果用网页上传，请确认仓库根目录有 Dockerfile 和 .github/workflows/docker.yml。不要只上传 ZIP。进入 Actions → Publish Docker image 查看结果。支持 main、master 推送和手动运行。工作流使用 GitHub 自动提供的 GITHUB_TOKEN，需要仓库允许 Actions 写入 Packages。无需上传 Codex 登录信息或代理密钥。

工作流运行测试后发布 Linux AMD64 和 ARM64 镜像。镜像名为全小写的 ghcr.io/owner/repo:latest，也可以指定 sha- 加完整提交哈希。默认安装构建时 npm 最新版 Codex CLI。自行构建时可以用 --build-arg CODEX_VERSION=版本号 固定版本。

## Linux 首次部署

将 compose.yaml 放入服务器的独立目录，在此目录操作。私有镜像先运行 docker login ghcr.io，输入 GitHub 用户名和有 read:packages 权限的访问令牌。仅首次创建 .env，替换下方的 owner/repo。

```bash
umask 077
if [ ! -e .env ]; then
  echo 'CODEX_PROXY_IMAGE=ghcr.io/owner/repo:latest' > .env
  echo "CODEX_PROXY_API_KEY=$(openssl rand -hex 32)" >> .env
fi
docker compose pull
docker compose run --rm proxy codex login --device-auth
docker compose up -d
docker compose ps
```

按终端提示在浏览器完成授权。登录数据保存在 codex-data 卷，避免使用 docker compose down -v。客户端 API Key 填 .env 中生成的密钥。不要把 .env 提交到仓库。

```bash
curl -fsS -H "Authorization: Bearer $(sed -n 's/^CODEX_PROXY_API_KEY=//p' .env)" http://127.0.0.1:3466/v1/models
```

默认仅在宿主机本地开放。远程使用时在客户端电脑运行 ssh -N -L 3470:127.0.0.1:3466 user@server，客户端填写 http://127.0.0.1:3470/v1。只向可信用户提供密钥，代理可调用 Codex 工具。

## 更新

```bash
docker compose pull && docker compose up -d
```

GitHub 工作流只发布镜像，服务器不会自动更新。
