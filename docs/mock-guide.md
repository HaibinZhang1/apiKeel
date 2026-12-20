# Mock 功能使用说明（开发 / 测试指南）

> 本文档面向前端、后端开发及测试人员，介绍如何在内网浏览器版 ApiKeel 中快速开启 Mock、切换正常与异常场景，以及按入参动态返回不同报文。
>
> 在系统页面内也可以随时查看本说明：**项目左侧工具栏「Mock 服务 → 使用说明」**、**HTTP Mock 节点「使用说明」**，或点击任意接口「文档」页 Mock 地址旁的 **「Mock 说明」**。

---

## 1. 三步快速上手

1. **打开项目 Mock 开关（项目管理员操作）**  
   进入项目后，在左侧工具栏点击 **Mock 服务** → **服务配置**，打开 **启用服务端 Mock** 并保存。  
   如果当前项目接口统一返回三层结构（`commonHeader` / `bizHeader` / `bizBody`），顺手打开下方的 **自动封装业务响应体**。

2. **替换请求的根地址**  
   在 **Mock 服务** 页面顶部复制本项目的 **Mock 根地址**，格式为：
   ```text
   http://<ApiKeel 服务器地址>/api/mock/<项目ID>
   ```
   把前端代理配置、Postman、测试脚本或下游系统的请求 BaseURL 改成这个地址，原有接口路径不变（例如 `/api/transfer/submit`）。

3. **直接发起请求**  
   Mock 地址支持免登录直接调用。如果管理员在「服务配置」中填写了 **访问校验 Token**，调用时带上请求头 `x-mock-token: <你的Token>`（或在 URL 后拼接 `?_mockToken=<你的Token>`）即可。

![项目级 Mock 服务配置](./images/mock/mock-service-config.png)

---

## 2. 两种用法怎么选

日常联调不需要每个接口都单独建 Mock 节点，按需选用即可：

| 你的需求 | 推荐方式 | 怎么用 |
| --- | --- | --- |
| 前端快速联调，只要有样例数据返回即可 | **接口默认 Mock**（免建节点） | 直接请求接口对应的 Mock 地址。系统优先返回接口「调试」页保存的响应示例；还没有示例时，按接口文档的返回字段自动生成 JSON。 |
| 按入参字段返回不同报文、把入参回填到返回值、修改 HTTP 状态码或模拟接口延时 | **HTTP Mock 节点**（自定义挡板） | 在接口「文档」页点击右上角 **创建 Mock 规则**（或在左侧目录右键接口 → **创建 HTTP Mock 规则**），一键带出路径、方法和示例 JSON，再补充条件分支即可。 |

**命中优先级（按顺序查找，先中先返回）：**

```text
已启用的 HTTP Mock 节点  >  接口「调试」页保存的响应示例  >  接口文档响应字段自动生成
```

![接口文档页复制 Mock 地址与一键创建 Mock 规则](./images/mock/synced-api-doc-mock.png)

---

## 3. 测试人员怎么切换正常 / 异常场景

### 方式 A：设为「默认 Mock」（全员共用）

1. 打开接口的 **调试** 页签，切到目标测试用例（例如「正常转账」或「收款账户冻结异常」）。
2. 在右侧 **响应示例** 区域点击 **设为默认 Mock**（已选中会显示绿色 **默认 Mock** 标记）。
3. 之后所有调用该接口的请求都会默认返回这份报文。

![在调试用例响应示例中设为默认 Mock](./images/mock/synced-api-debug-default-mock.png)

### 方式 B：用请求头临时指定场景（个人独享，不影响别人）

多人同时测试同一个接口时，不需要反复切默认 Mock，只要在请求头里带上用例名即可：

```bash
curl -X POST "http://<ApiKeel地址>/api/mock/<项目ID>/api/transfer/submit" \
  -H "Content-Type: application/json" \
  -H "x-mock-case: 收款账户冻结异常" \
  -d '{"bizBody": {"payerAcctNo": "6222021001000088881"}}'
```

- `x-mock-case` 既支持匹配接口 **调试** 中的用例名，也支持匹配 **HTTP Mock 节点** 中的响应标签名。
- 只对当前这一次请求生效，不会影响其他同事。

### 方式 C：按入参字段自动匹配（最接近真实后端）

需要像真实服务一样“传什么账号就返什么结果”时，使用 HTTP Mock 节点：

1. 在接口「文档」页点 **创建 Mock 规则**，自动生成一个 HTTP Mock 节点并带出默认成功响应。
2. 在响应配置区点击 `+` 新建一个异常分支（如「收款账户冻结异常」）。
3. 点击 **添加触发条件**，按界面下拉框填写匹配规则：
   - **字段来源**：请求体 Body / 查询参数 Query / 请求头 Header / 路径参数 Path
   - **字段路径**：例如 `bizBody.payeeAcctNo`（支持多层点路径与数组下标）
   - **比较方式**：等于 / 不等于 / 包含 / 存在 / 大于 / 小于 / 正则
   - **匹配值**：例如 `ERR_FROZEN`
4. 填写该分支对应的返回 JSON（可顺便设置 HTTP 状态码或响应延时毫秒数），点底部 **保存配置**。

保存后，测试只要在请求体里传入 `"payeeAcctNo": "ERR_FROZEN"`，就会自动命中异常报文，无需改请求头。

![HTTP Mock 节点按入参字段配置触发条件](./images/mock/mock-node-condition.png)

---

## 4. 在返回报文里动态带入入参和随机值

在 HTTP Mock 节点的 **固定 JSON 返回** 以及项目级的 **三层响应外框模板** 中，都可以写 `{{...}}` 占位符，返回时系统会自动替换成本次请求的真实值或随机值：

| 占位符写法 | 说明 | 示例 |
| --- | --- | --- |
| `{{$body.字段路径}}` | 读取 JSON 请求体里的字段（支持多层嵌套和数组） | `{{$body.bizBody.payerAcctNo}}`、`{{$body.items[0].id}}` |
| `{{$query.参数名}}` | 读取 URL 查询参数（如 `?page=2`） | `{{$query.page}}` |
| `{{$header.请求头名}}` | 读取请求头（不区分大小写） | `{{$header.x-trace-id}}` |
| `{{$path.参数名}}` | 读取路径参数（URL 配置了 `:id` 时可用） | `{{$path.id}}` |
| `{{$reqSeqNo}}` / `{{$sceneCode}}` | 自动提取三层请求报文里的流水号 / 场景码 | `"reqSeqNo": "{{$reqSeqNo}}"` |
| `{{$timestamp}}` / `{{$datetime}}` / `{{$isoTime}}` / `{{$date}}` | 当前毫秒时间戳 / 日期时间 / ISO 时间 / 日期 | `"respTime": "{{$isoTime}}"` |
| `{{$uuid}}` / `{{$randomInt}}` | 随机唯一编号 / 随机 6 位整数 | `"orderNo": "EBK{{$randomInt}}"` |
| `{{变量 \| 默认值}}` | 入参未传该字段时自动回退到竖线后面的默认值 | `{{$body.bizBody.currency \| CNY}}` |

### 固定 JSON 写法示例

```json
{
  "orderNo": "EBK{{$randomInt}}",
  "tradeStatus": "ACCEPTED",
  "payerAcctNo": "{{$body.bizBody.payerAcctNo | 622200000000}}",
  "payeeAcctNo": "{{$body.bizBody.payeeAcctNo}}",
  "amount": "{{$body.bizBody.amount | 0}}",
  "respTime": "{{$isoTime}}"
}
```

### curl 联调验证示例

```bash
curl -i -X POST "http://<ApiKeel地址>/api/mock/<项目ID>/api/transfer/submit" \
  -H "Content-Type: application/json" \
  -d '{
    "commonHeader": { "reqSeqNo": "REQ20261220001" },
    "bizHeader": { "sceneCode": "EBANK_TRANSFER_SUBMIT" },
    "bizBody": {
      "payerAcctNo": "6222021001000088881",
      "payeeAcctNo": "ERR_FROZEN",
      "amount": 100
    }
  }'
```

---

## 5. 三层响应外框说明（防重复封装）

- **自动套外框**：如果后端 OpenAPI 文档只描述了 `bizBody` 业务字段，在「Mock 服务 → 服务配置」开启 **自动封装业务响应体** 后，Mock 返回业务 JSON 时会自动包上 `commonHeader` 和 `bizHeader`。
- **防重复包两层**：默认开启 **防重复封装**。如果调试用例保存的响应示例或 Mock 节点里的 JSON 已经包含完整的 `commonHeader` 与 `bizBody`，系统会自动识别并原样返回，不会重复套两层。
- **单个节点跳过外框**：如果某个 HTTP Mock 节点需要返回非三层结构（如第三方回调格式），取消勾选该节点响应区里的 **按项目配置包入外框** 即可。

---

## 6. 常见问题排查

1. **返回 `403`（服务端 Mock 未开启）**  
   项目管理员进入 **Mock 服务 → 服务配置**，打开 **启用服务端 Mock** 并保存。

2. **返回 `401`（Mock Token 校验失败）**  
   该项目配置了访问校验 Token，请在请求头加上 `x-mock-token: <Token>`，或在 URL 末尾加上 `?_mockToken=<Token>`。

3. **返回 `404`（未匹配到对应的 Mock 规则或接口）**  
   依次核对：请求方法（GET/POST）是否一致、路径是否拼写正确、对应 HTTP Mock 节点的 **启用 Mock API** 开关是否打开。

4. **怎么看刚才那次请求命中了哪条规则？**  
   - 查看响应头里的 `X-Mock-Source`（命中来源）和 `X-Mock-Rule`（命中的节点/用例名）；
   - 或直接打开 **Mock 服务 → 调用日志**，查看最近 7 天内每次请求的入参、出参、状态码、耗时与命中说明。

5. **改完响应示例或 Mock 规则，前端看到的数据没变化？**  
   确认前端调用的地址确实是 `/api/mock/<项目ID>/...`（而非直连测试环境），并确认页面上的 **保存** / **保存配置** 按钮已点击生效。
