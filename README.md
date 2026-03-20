# AutoInterviewSys

这是一个自动访谈系统，包含 3 个核心页面：

- 登录页
- 麦克风检测页
- 正式访谈页（包含直接题与追问题）

## 技术栈

- 前端：React + Vite + TypeScript
- 后端：FastAPI
- 端到端测试：Playwright
- MCP 封装：Python `mcp` 服务，对外暴露 `run_e2e_flow`

## 调用链路

```text
LLM
  -> MCP 工具：run_e2e_flow(request)
  -> FastAPI / ScenarioRunner
  -> Playwright 场景脚本
  -> DebugCollector 生成 RunResult
  -> FastAPI 返回 JSON
  -> MCP 工具将 JSON 返回给调用方
```

## 主要功能

- 登录表单采集 `name`、`major`、`age` 和 `student_id`
- 麦克风页面会自动检测当前设备是否存在可用麦克风
- 访谈流程支持直接题和追问题两类题型
- 追问题会先分析回答，再连续追问最多 3 轮
- 后端提供 `POST /api/testing/run-e2e-flow` 接口用于端到端验证
- 本地 MCP 服务会把 `run_e2e_flow` 请求转发给 FastAPI

## 本地运行

1. 安装前端依赖：

```powershell
npm install
npm --prefix frontend install
```

2. 安装后端依赖：

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
```

3. 安装 Playwright 浏览器：

```powershell
npx playwright install chromium
```

4. 启动应用：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\restart-app.ps1
```

前端地址：`http://127.0.0.1:4173`

后端地址：`http://127.0.0.1:8000`

## 常用命令

```powershell
npm --prefix frontend run build
.\.venv\Scripts\python -m compileall backend
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/testing/run-e2e-flow -ContentType "application/json" -Body "{}"
npm run mcp:server
```

## 关键目录

- `frontend/src/pages/`：页面实现
- `backend/app/services/interview_engine.py`：访谈编排与追问逻辑
- `backend/app/testing/scenario_runner.py`：FastAPI 到 Playwright 的桥接
- `backend/app/mcp/server.py`：MCP 工具封装
- `scripts/run-e2e-flow.mjs`：Playwright 端到端脚本
