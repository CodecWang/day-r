# HTTPS development

[中文](#中文)

After `pnpm dev:setup`, stop `pnpm dev` if running and start `pnpm dev:https`.
No system certificate tool or `.env` edit is needed. Use a trusted LAN only.
This is not a production deployment mode.

1. Check the URL printed in the terminal. Next.js binds to the first private
   IPv4 address on `WEB_PORT`. If a VPN or another adapter was selected,
   restart with the computer's LAN address, e.g. `pnpm dev:https 192.168.1.20`.
2. On first launch, the command creates a local certificate authority (CA).
   Securely transfer **only** `~/.dayr/dev-https/dayr-ca.crt` to each test
   device. **Never share `.key` files.**
3. Install the CA in the device or browser trust store. On iOS, install the
   profile, then enable full trust under Settings → General → About → Certificate
   Trust Settings. On Android, choose Install a certificate → CA certificate.
4. Open the printed HTTPS URL on all devices, including the development
   computer. Sign-in uses that exact origin, not localhost. Do not bypass TLS
   warnings. If needed, allow only the Web port through the LAN firewall.

Each launch issues a new server certificate. Restart after an IP change;
the CA stays the same for two years. Remove trust when testing is finished.
To replace an expired CA, remove its trust, move `~/.dayr/dev-https/` aside,
restart and trust the new CA.

## 中文

完成 `pnpm dev:setup` 后，先停止正在运行的 `pnpm dev`，再运行 `pnpm dev:https`。
无需额外安装证书工具或修改 `.env`。仅在可信局域网中使用，不适用于生产部署。

1. 确认终端打印的地址。Next.js 默认绑定第一个私有 IPv4 地址，端口由 `WEB_PORT` 决定。
   如果选中了 VPN 或其他网卡，可指定开发电脑的局域网地址重新启动，例如 `pnpm dev:https 192.168.1.20`。
2. 首次启动会自动生成本地根证书。请通过安全渠道将 **`~/.dayr/dev-https/dayr-ca.crt`** 传到测试设备，**切勿分享 `.key` 私钥文件**。
3. 在设备或浏览器中安装并信任该根证书。iOS 安装描述文件后，还需在「设置 → 通用 → 关于本机 → 证书信任设置」开启完全信任。Android 选择「安装证书 → CA 证书」。
4. 所有设备（包括开发电脑）都使用终端打印的 HTTPS 地址。登录时会校验该来源，请勿改用 localhost 或跳过证书警告。如需调整防火墙，仅向可信局域网开放 Web 端口。

每次启动都会重新签发服务证书。IP 变化后重启即可，无需重新安装根证书。
根证书有效期为两年，测试结束后请移除信任。证书到期后，先移除旧证书的信任，
再移走 `~/.dayr/dev-https/` 目录，重新启动并信任新证书。
