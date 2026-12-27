# 本机 MCP 探索服务

1.4.8 正式 App 内含 `Contents/Resources/ExplorationMCP.mjs`，使用 Node 22+ 和官方 MCP TypeScript SDK，通过 stdio 提供工具。无新增 HTTP 监听端口；内部维持与助手的本机鉴权 WebSocket，重新连接时读取当前端口和令牌，配置和日志不含凭据。不自动重试有副作用的请求，断连后须先检查实际状态。

## 接入 Codex

```sh
codex mcp add boss-assistant -- /opt/homebrew/bin/node /Applications/首领助手.app/Contents/Resources/ExplorationMCP.mjs
```

Node 路径按机器实际安装位置调整。先运行助手、完成注入并进入角色。MCP 进程由调用端启动，无需额外常驻守护程序。正式包中的服务及依赖已合并，不依赖仓库的 node_modules。

工具列表是否立即出现在已有聊天取决于客户端刷新；不能把写入配置当成当前聊天已经热加载成功。当前聊天可使用仓库的协议客户端，实际仍走 MCP 握手、tools/call 和标准结果：

```sh
node mcp/call.mjs game_state
node mcp/call.mjs game_map '{"areaId":7,"includeFog":true}'
node mcp/call.mjs game_watch '{"seconds":5,"intervalMs":1000}'
node mcp/call.mjs game_render '{}' /tmp/game-ui.jpg
```

该仓库客户端需要 `npm ci --prefix mcp` 安装开发依赖；客户端 stderr 显示进度，stdout 仅为结果，不输出图片 base64。

## 工具与传输

| 工具 | 行为 |
| --- | --- |
| game_map | 区域解锁、子地图、事件ID与坐标、完成状态、前置条件、已观测迷雾 |
| game_state | 场景、生命、死亡/自动战斗、附近敌人实体ID/位置/血量和原生寻路状态，只读 |
| game_magic_stones | 读取当前角色魔石背包、潜能、实装和保存方案，或单独读取游戏配置，只读 |
| game_magic_stone_effects | 查询当前实装对应的服务器「镶嵌效果」，返回真实属性和游戏显示值，只读 |
| game_set_magic_stones | 按确切背包格或当前槽位更换正在使用的魔石方案，等待服务器确认实装 |
| game_ui | 过滤3D后的可见2D界面树、窗口列表、文字、父子关系、按钮编号与快照版本，可传viewId聚焦窗口 |
| game_render | 原生 JPEG 作为 MCP image 内容返回；目前3D黑色，仅UI，需窗口截图补足 |
| game_move | 原生位置寻路，结果需再次观察 |
| game_follow | 原生单事件跟随，保留已完成、解锁和事件范围限制 |
| game_click | 使用最近界面快照编号，原生按钮按下/松开流程 |
| game_stop | 退出原生寻路并停止野外自动战斗，之后核验状态 |
| game_watch | 1–30秒持续采样，间隔0.5–5秒；返回真实变化快照。客户端提供 progress token 时发送标准进度通知。取消观察不取消游戏移动，需 game_stop |

另提供 `game://exploration/guide` 只读资源，说明逐步核验流程和当前任务排除项。

操作使用请求/响应，状态采用按需连续观察；不把全量截图不断塞进上下文。`game_watch` 是有边界的观察调用，不是后台无人值守执行循环。stdio 也支持服务器通知，不必为了本机状态观察另开网络服务。远程多客户端场景才需要考虑 Streamable HTTP 及独立认证。

本任务排除方尖碑和聚魂匣；不购买、不分享、不消耗付费资源、不绕过开放与账号保护。`requested=true` 不等于完成。接口底层细节和限制见 [探索API](探索API.md)。

## 验证

```sh
npm ci --prefix mcp
npm test --prefix mcp
node mcp/build.mjs
node mcp/live-test.mjs
node scripts/test-exploration-live.mjs --move
```

模拟测试覆盖真实 SDK 协议握手、工具schema、参数拒绝、错误、图像内容、流式进度和资源读取。live-test 连接已安装正式包和实际游戏；移动实测只允许已经验证的入口附近短距离往返，避免误用到其他位置。新地图采集、宝箱、传送石和Boss成功完成必须等开放后按实际状态验证。

参考：[官方SDK传输说明](https://ts.sdk.modelcontextprotocol.io/server)、[MCP进度通知](https://modelcontextprotocol.io/specification/2025-11-25/basic/utilities/progress)、[Codex MCP配置](https://developers.openai.com/codex/mcp)。

## 魔石背包和潜能

以下命令需要安装支持该接口的助手版本并加载相应的运行脚本。调用只读取客户端已加载的数据，不会打开背包、查询游戏服务器或更改镶嵌。

```sh
node mcp/call.mjs game_magic_stones '{"section":"inventory"}'
node mcp/call.mjs game_magic_stones '{"section":"catalog"}'
```

`inventory` 是默认项。`bag.cells` 按真实格位列出数量、品质、形状、基础属性、绑定和锁定状态、保存方案引用，以及每条潜能的 ID、原始掷值和游戏显示值。`bag.totalCount` 只在脚本观察到自然的背包全量同步后给出，未确认时为 `null`；`observedCount` 是当前已观察的数量。`equipped` 与 `plans` 是单列的槽位和方案，未加载时为 `null`；同一颗魔石可能同时出现在这几处，不应把它们相加。

`catalog` 返回完整的客户端潜能表、底材、形状、专精与组合、常规和旧魔石抽取方案、数值档位、共鸣品质权重。潜能按 ID 匹配，同名词条可能有不同上限。配置中的抽取权重是相对权重。已装备技能的触发以及角色实战最终数值不由这份静态表决定。

1.6.9 起，先读取 `inventory` 获取同一会话中有效的 `revision`。只有背包同步、实际槽位与当前上阵方案一致时才返回它。准备完成后，用 `game_set_magic_stones` 提交明确要求变化的槽位。下例是从背包第 0 格更换第 2 个镶嵌槽，数字是客户端从 0 开始的索引。

```sh
node mcp/call.mjs game_set_magic_stones '{"revision":"填写刚读取的revision","changes":[{"slotId":1,"from":"bag","index":0}]}'
node mcp/call.mjs game_magic_stone_effects '{}'
```

未指定的槽位保留；重排已有魔石用 `from: "equipped"` 和实际源槽位索引，互换时显式指定两边。接口只保存正在使用的真实方案。当前已完成同一搭配时返回 `changed: false`。只在核对服务器实装后返回 `confirmed: true`；如果保存超时，重新读取实际槽位再决定下一步。账号保护、临时镶嵌预览、预设编辑、队伍跟随、副本或正在攻略时不提交。

效果接口等待带本次查询标记的游戏服务器回复，返回当前组合、原始属性值和对应游戏显示文本。返回 `complete: false` 时，未返回的属性标记为 `null`。没有实测读数时不能用配置估算填补。

## 1.6.0 新增工具

`game_event`（只读精确事件检查）、`game_teleports`（只读传送石规划）、`game_teleport`（按已激活石 ID 原生传送）、`game_interact`（按精确事件 ID 原生放大镜交互）。共13个工具。地图与交互不再依赖截图定位；原有通用 UI 工具作为确有必要时的回退。新工具需更新正式包并重新注入；已有聊天未热加载时可用 `node mcp/call.mjs 工具名 JSON` 经真实 MCP 调用。

可复用项目技能为 `.agents/skills/hero-alliance-exploration/SKILL.md`，有界控制器为 `scripts/explore-area.mjs`。排除方尖碑和聚魂匣，神像须用户授权。所有操作均需再次读取实际状态验证。

实机回归脚本 `node mcp/live-exploration-test.mjs` 默认检查数据与拒绝保护；仅在已授权免费传送实测时传入 `--teleport 传送石事件ID`，核验实际落点并确认计数不变。不会重做已完成事件，不以未执行的正向交互测试冒充通过。

## 刺客木桩测试（1.7.0）

- `game_dummy_sample {}` 读取木桩统计时长、总伤害、秒伤、距离、自动状态和刺客图标。每次会刷新 UI revision。ready 为普通图标无禁用标记，cooldown 为有禁用标记，full 为双刀图标。图标可包含待出手时间，无法从图标证明每次伤害都获得增幅。
- `game_dummy_ambush {}` 在明确授权的木桩测试中尝试一次向前走位。仅允许角色在野外木桩六米内、刺客图标就绪、自动战斗及助手键盘功能已开启时开始。复用游戏内前进方向，不向系统发送键盘事件。不会替用户切换魔石、技能或重置统计。
- 每次移动上限约 2.35 秒，距离达到 12 米或图标变化即松开。检测到手动键盘输入则让出控制。出现账号保护、阻挡窗口、连接异常或不可识别状态时中止。游戏原有按键心跳过期后会清除移动。返回的是停止前最后一次采样，需要读回位置和图标确认效果。不要并行操作其他控制器。

## 1.7.4 自由队调试

通过现有鉴权连接调用。已安装应用重启并重新注入后，先用以下只读命令核验。

```sh
node mcp/call.mjs game_party_status
node mcp/call.mjs game_party_settings
```

- `game_party_status` 提供 compatible、inTeam、leader、teamId、leaderId、followDialog、synced、managed、debugOwned、blockedBy、observedEvents、teamCooldowns 和 candidate。candidate 仅取有效期内最新符合条件的自由招募，不返回普通聊天。
- `game_party_configure` 接收 patch 对象，例如 `{"patch":{"minutes":10,"age":15,"pollution":1}}`。先读设置获取全部键，修改需停止自动攻略。enabled 是总开关，observe 是仅观察。pollution 取 0 忽略、1 全区、2 当前分图、3 所选点。host、publish、join 分别控制带队、发布和跟队。配置会保存。
- `game_party_action` 是独立的真实单步操作，即使自动组队关闭或仅观察也会执行。须先停止攻略和集火。每次仅执行一个 action。create 建立免审核自由队。join 需要填写刚读取的 candidate.teamId，候选变化即拒绝。follow 需要核对 followDialog 为真，点击后检查 synced。recruit 仅发布到招募频道，须用户授权并传与设置 ad 完全一致的 text。leave 退出。除 create 外都要传字符串 teamId。仅操作当前连接调试接口创建或加入的队伍。每次执行后读状态确认，requested 不代表完成，不能盲目重试。
- 自动组队只在应用内的自动攻略中运行。停止、断连或身份变化不会自动接管留存队伍。跟队时禁止派发个人首领寻路，遇到未知弹窗不自动确认。污染和冷却分开验证，事件来源未知时按配置等待或退出。

1.7.8 起 game_party_configure 的 threshold 设为 0 表示至少一半刷新后开队并清完整轮。1 至 10 为固定建队门槛，低于固定门槛可单打。

1.7.9 起 firstFightSeconds 为入队后首次开打时限（15 至 120 秒，默认 40）。

1.8.1 起 firstFightSeconds 与 nextFightSeconds 分别控制首战和后续首领间隔（各 15 至 120 秒，方案默认各 30 秒）。

## 1.9.0 神器方案

- `node mcp/call.mjs game_artifact_plans` 只读查询已保存方案、当前使用项及「永恒日常挂机」的精确匹配结果。可用时返回 plans、currentId 和唯一匹配的 targetId。
- `node mcp/call.mjs game_use_idle_artifact` 仅在获得用户授权且已停止自动攻略和附近集火时调用。目标固定为「永恒日常挂机」。active 表示已经使用，changed 表示切换后已核对。出现 unconfirmed 或断线时先只读查询，不自动重发。其他状态见 text。

自动攻略启动时由助手内部单独执行一次，无需另行调用。
