# HTTPS development

[中文](#中文)

After `pnpm dev:setup`, stop `pnpm dev` if running and start `pnpm dev:https`.
No system certificate tool or `.env` edit is needed. Use a trusted LAN only.
This is not a production deployment mode.

1. Use the **Local** URL (`https://localhost:1224` by default) on the computer
   and the **Network** URL on other devices. Next.js binds to the first private
   IPv4 address on `WEB_PORT`. The launcher forwards loopback traffic to it.
   If a VPN or another adapter was selected,
   restart with the computer's LAN address, e.g. `pnpm dev:https 192.168.1.20`.
2. On first launch, the command creates a local certificate authority (CA).
   On macOS, if the certificate is not trusted, an interactive launch offers
   to trust the CA for SSL in your login keychain. Check the path and fingerprint
   before entering `y` and approving any macOS prompt. This trusts **all** TLS
   certificates issued by this CA, not just DayR. Declining, CI and non-interactive
   launches leave the keychain unchanged.
3. For other devices or manual installation, use the device or browser trust store.
   Securely transfer **only** `~/.dayr/dev-https/dayr-ca.crt` to each test
   device. **Never share `.key` files.**
   On iOS, install the
   profile, then enable full trust under Settings → General → About → Certificate
   Trust Settings. On Android, choose Install a certificate → CA certificate.
4. Sign in separately on localhost and the LAN IP; they do not share cookies
   or browser preferences. Do not bypass TLS
   warnings. If needed, allow only the Web port through the LAN firewall.

Each launch issues a new server certificate. Restart after an IP change;
the CA stays the same for two years. Remove trust when testing is finished.
To replace an expired CA, remove its trust, move `~/.dayr/dev-https/` aside,
restart and trust the new CA.

## 中文

完成 `pnpm dev:setup` 后，先停止正在运行的 `pnpm dev`，再运行 `pnpm dev:https`。
无需额外安装证书工具或修改 `.env`。仅在可信局域网中使用，不适用于生产部署。

1. 开发电脑用脚本打印的 **Local** 地址（默认 `https://localhost:1224`），其他设备用 **Network** 地址。
   Next.js 默认绑定第一个私有 IPv4 地址，端口由 `WEB_PORT` 决定，启动脚本转发本机回环连接。
   如果选中了 VPN 或其他网卡，可指定开发电脑的局域网地址重新启动，例如 `pnpm dev:https 192.168.1.20`。
2. 首次启动会自动生成本地根证书。macOS 交互启动时若证书尚未受信任，脚本会询问是否将根证书导入当前用户的登录钥匙串并用于 SSL 信任。
   核对路径和指纹后输入 `y`，按需确认系统提示。此操作会信任该根证书签发的**所有 TLS 证书**，不限于 DayR。拒绝、CI 或非交互启动均不会修改钥匙串。
3. 其他设备或手动安装时，请通过安全渠道将 **`~/.dayr/dev-https/dayr-ca.crt`** 传到测试设备，并在设备或浏览器中安装和信任。**切勿分享 `.key` 私钥文件**。
   iOS 安装描述文件后，还需在「设置 → 通用 → 关于本机 → 证书信任设置」开启完全信任。Android 选择「安装证书 → CA 证书」。
4. localhost 和局域网 IP 不共享登录状态或浏览器偏好，需要分别登录。不要跳过证书警告。如需调整防火墙，仅向可信局域网开放 Web 端口。

每次启动都会重新签发服务证书。IP 变化后重启即可，无需重新安装根证书。
根证书有效期为两年，测试结束后请移除信任。证书到期后，先移除旧证书的信任，
再移走 `~/.dayr/dev-https/` 目录，重新启动并信任新证书。
