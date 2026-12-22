# 更新包签名

从 v1.3.0-beta.1 之后的第一个版本起，每个 Release 都带 `SHA256SUMS.txt.sig`：用一把固定的 Ed25519 钥匙给 `SHA256SUMS.txt` 签的名。应用自动更新前核对三样，差一样就拦下，不下载也不安装：

1. 签名出自这把钥匙。
2. 安装包文件名里的版本，就是正要更新到的版本。旧包的签名一直有效，不核对版本就能被拿来冒充新版。
3. 下载到的文件和清单里的 SHA-256 一致。

以前只有第 3 项，而清单和安装包放在同一页，能换掉安装包的人也能换掉清单。

## 发版时

不用做什么。`release-installers.yml` 在每次推送时先核对钥匙（`signing-key`），打标签后自动签名并上传。不要手工往 Release 里换安装包：清单对不上，已装好的应用会拒绝更新。

## 钥匙在哪

- 公钥：[`desktop/src/release-signature.mjs`](../desktop/src/release-signature.mjs)，随应用发布。
- 私钥：仓库的 Actions 密钥 `FUCKPILOT_RELEASE_KEY`，加维护者自己电脑上的一份备份。GitHub 上的密钥存进去就读不出来，备份丢了就没有第二份。
- 私钥不进仓库、不进日志。测试用运行时临时生成的钥匙。

## 换钥匙

已装好的应用只认自己带的公钥。用旧钥匙签一个带新公钥的版本，等大家更新到它，之后才能改用新钥匙。

- 私钥丢了：装好的应用不再接受任何自动更新，只能请用户手动下载重装。
- 私钥泄露：马上按上面的步骤换，并在 Release 说明里讲清楚。

## 手动核对

需要 OpenSSL 3 或更新的版本。

```
curl -LO https://github.com/DomingoUnizar/FuckPilot/releases/download/<标签>/SHA256SUMS.txt
curl -LO https://github.com/DomingoUnizar/FuckPilot/releases/download/<标签>/SHA256SUMS.txt.sig
openssl pkeyutl -verify -pubin -inkey release-key.pub.pem -rawin -in SHA256SUMS.txt -sigfile SHA256SUMS.txt.sig
sha256sum -c SHA256SUMS.txt --ignore-missing
```

`release-key.pub.pem` 是上面那个文件里的公钥，原样存成文件即可。

## 它不管什么

- 首次安装时 Windows 的「未知发布者」和 macOS 的「无法验证开发者」照旧。那要用维护者实名购买的证书，自己签一张不会让提示消失。
- 能改这个仓库的 Actions 的人，也就能用这把钥匙签名。它防的是只动得了发布页或下载链路的人。
- v1.2.0 和 v1.3.0-beta.1 不认识签名，更新时仍只核对 SHA-256。
