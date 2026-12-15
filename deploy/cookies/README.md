# Cookie 配置说明（YouTube / Bilibili 必需）

这台服务器在新加坡 AWS。YouTube 会把机房 IP 判定为爬虫（`Sign in to confirm you're not a bot`），
Bilibili 直接返回 `HTTP 412`。两者都只能靠**你自己的登录 cookie** 绕过。

## 为什么需要你做这一步

cookie 无法由脚本生成，必须从你本地已登录的浏览器导出。导出一次可用数周到数月，
过期后重导即可。这一步只做一次，之后 cron 每天自动跑都不需要人管。

## 操作步骤

1. **在本地 Chrome / Edge 安装扩展** `Get cookies.txt LOCALLY`
   （Chrome 应用商店搜这个名字；注意不要装成同名的云端版本，要选 "LOCALLY" 那个，cookie 不会上传）

2. **登录要用的站点**：`youtube.com`（或 `music.youtube.com`）、`bilibili.com`

3. **导出**：在该站点页面点扩展图标 → `Export`（或 `Copy` 后自己存成 txt）

4. **重命名并上传**，文件名随意，但必须是 `.txt` 结尾：

   ```bash
   scp -i ~/.ssh/XJP-2C2G.pem youtube.com_cookies.txt ubuntu@13.229.139.131:/tmp/
   ssh -i ~/.ssh/XJP-2C2G.pem ubuntu@13.229.139.131 \
     'sudo install -m 600 -o ubuntu -g ubuntu /tmp/youtube.com_cookies.txt \
        /opt/vinypulse/deploy/cookies/youtube.txt'
   ```

   Bilibili 同理导出成 `bilibili.txt`。**目录里可以有多个 txt，脚本会自动合并**，
   所以按站点分别导出再丢进来就行，不用手工拼。

5. **权限必须是 600**（cookie 等同账号凭据）：

   ```bash
   chmod 600 /opt/vinypulse/deploy/cookies/*.txt
   ```

## 验证是否生效

```bash
/opt/vinypulse/deploy/fetch-music.py --doctor
```

期望输出变成：

```
== cookies ==
  路径: /opt/vinypulse/deploy/cookies
  条目: 1234 行
  站点: .bilibili.com, .youtube.com

== 站点可达性 ==
  youtube     可下载
  bilibili    可下载
```

如果仍显示「需要 cookies」，常见原因：

| 现象 | 原因 |
|---|---|
| 条目数为 0 | 文件是空的，或扩展导出的是 JSON 而不是 Netscape 格式 |
| 站点列表里没有 youtube.com | 导出时不在 youtube.com 页面，或没登录 |
| 仍然报 bot 验证 | cookie 已过期（YouTube 的 `SAPISID` / `__Secure-3PSID` 会定期轮换），重新导出 |
| 报 `HTTP 412` | Bilibili 的 cookie 缺 `SESSDATA`，重新登录后再导 |

## 过期后怎么办

重新导一次，覆盖同名文件即可，不用改任何配置：

```bash
scp -i ~/.ssh/XJP-2C2G.pem 新导出的.txt ubuntu@13.229.139.131:/tmp/c.txt
ssh -i ~/.ssh/XJP-2C2G.pem ubuntu@13.229.139.131 \
  'sudo install -m 600 -o ubuntu -g ubuntu /tmp/c.txt /opt/vinypulse/deploy/cookies/youtube.txt && rm /tmp/c.txt'
```

## 安全提示

- 目录权限已是 `700`，文件 `600`，只有 `ubuntu` 用户可读。
- `cookies/` 已在 `.gitignore` 之外，**不要把它提交到 git**，也不要贴到公开的地方。
- 如果不放心，可以用一个专门的小号登录，只用来导 cookie。
- 随时可以作废：在浏览器里「退出所有设备」，旧 cookie 立即失效。
