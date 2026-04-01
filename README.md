# AutoInterview

AutoInterview 是一个自动访谈系统，包含登录、麦克风检测、语音转写、正式访谈、追问生成、题库管理、访谈记录落库。

## 0. 30 秒最短启动（演示用）

前提：你已经完成过一次依赖安装（`.venv`、`requirements.txt`、`frontend` 依赖）。

```powershell
cd d:\AutoInterviewSys
.\.venv\Scripts\Activate.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\restart-app.ps1
```

启动后直接访问：

- `http://127.0.0.1:4173`（前端）
- `http://127.0.0.1:8000/api/health`（后端健康检查）

## 1. 运行环境要求

- Windows 10/11
- Node.js 22.x
- Python 3.11.x
- MySQL 8.x（本项目默认：`127.0.0.1:3306` / `root` / `123456`）

## 2. 首次安装

在项目根目录执行：

```powershell
cd d:\AutoInterviewSys
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
npm install
npm --prefix frontend install
```

说明：

- 后端必须使用项目虚拟环境：`d:\AutoInterviewSys\.venv`
- 如果 PowerShell 提示执行策略限制，可先执行：

```powershell
Set-ExecutionPolicy -Scope Process Bypass
```

## 3. 启动与停止

### 3.1 一键重启（推荐）

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\restart-app.ps1
```

### 3.2 分开启动

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start-backend.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\start-frontend.ps1
```

### 3.3 停止服务

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\stop-app.ps1
```

## 4. 访问地址

- 前端：`http://127.0.0.1:4173`
- 后端健康检查：`http://127.0.0.1:8000/api/health`
- 后端文档：`http://127.0.0.1:8000/docs`
- 题库管理页：`http://127.0.0.1:4173/admin/questions`

## 5. 配置说明（.env）

项目根目录 `.env` 会覆盖后端默认配置。当前建议保留：

```env
AUTO_INTERVIEW_WHISPER_DEVICE=auto
AUTO_INTERVIEW_WHISPER_COMPUTE_TYPE=int8
AUTO_INTERVIEW_WHISPER_MODEL_SIZE=tiny

AUTO_INTERVIEW_FULI_USERNAME=chaotai_chensiting
AUTO_INTERVIEW_FULI_PASSWORD=bqqxll
BIFROST_ADMIN_USERNAME=chaotai_chensiting
BIFROST_ADMIN_PASSWORD=bqqxll
```

MySQL 相关变量：

- `AUTO_INTERVIEW_MYSQL_HOST`
- `AUTO_INTERVIEW_MYSQL_PORT`
- `AUTO_INTERVIEW_MYSQL_USER`
- `AUTO_INTERVIEW_MYSQL_PASSWORD`
- `AUTO_INTERVIEW_MYSQL_DATABASE`

## 6. 启动后自动行为

- 自动创建数据库：`auto_interview_sys`
- 自动创建表：`interview_questions`、`interview_records`、`admin_users`
- 自动插入管理员默认账号：`admin / 123456`（若不存在）
- 自动初始化默认题库和示例题库

## 7. 语音转写与追问

### 7.1 语音转写

- 前端录音后上传到：`POST /api/asr/tasks`
- 后端异步转写后通过：`GET /api/asr/tasks/{task_id}` 轮询结果
- 后端会自动检测 CUDA 12 运行库；缺失时自动回退 CPU

### 7.2 追问生成

- 追问由 `backend/app/services/interview_engine.py` 中 `_build_followup_prompt` 调用模型生成
- 终端日志关键字：
  - `[followup][request]`
  - `[followup][model_raw]`
  - `[followup][model_prompt]`
  - `[followup][model_error]`
  - `[followup][fallback_prompt]`

若模型鉴权失败（例如 401），系统会自动使用兜底追问模板，不影响流程继续。

## 8. 访谈记录落库

每题落库到 `interview_records`，包含：

- 用户信息：姓名、专业、年级、学号、性别、学历层次
- 访谈信息：项目名、题号、题型、题目内容
- 回答信息：
  - `answer`（主回答）
  - `第一次追问` ~ `第五次追问`
  - `第一次追问回答` ~ `第五次追问回答`

入库成功会在后端日志打印：

- `[db][interview_records][inserted] ...`

## 9. 常用验证命令

```powershell
# 后端健康检查
Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8000/api/health

# 前端构建
npm --prefix frontend run build

# ASR 独立测试（服务层 + API）
powershell -ExecutionPolicy Bypass -File .\scripts\run-asr-tests.ps1

# 端到端流程测试
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/testing/run-e2e-flow -ContentType "application/json" -Body "{}"
```

## 10. 日志文件位置

- 后端标准输出：`test-artifacts/backend.log`
- 后端错误输出：`test-artifacts/backend.err.log`
- 前端标准输出：`test-artifacts/frontend.log`
- 前端错误输出：`test-artifacts/frontend.err.log`
