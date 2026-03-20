# 前端说明

该目录使用 `React + TypeScript + Vite` 构建前端页面，是自动访谈系统的用户界面部分。

## 当前作用

- 提供登录页、麦克风检测页、访谈页
- 通过浏览器调用后端 FastAPI 接口
- 配合 Playwright 完成端到端流程验证

## 开发命令

```powershell
npm install
npm run dev
npm run build
```

## 说明

- 当前项目基于 Vite 模板初始化，并已接入业务页面代码
- 如果后续需要增强类型检查或 ESLint 规则，可以在 `eslint.config.js` 中继续扩展
- 如需启用 React Compiler，请参考 React 官方安装文档按需接入
