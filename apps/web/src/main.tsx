import React from "react";
import ReactDOM from "react-dom/client";
import { ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import "antd/dist/reset.css";
import AuthGate from "./AuthGate";
import { familyTheme } from "./theme";
import "./styles.css";
import "./shell.css";
import "./overview.css";

function Root() {
  return (
    <ConfigProvider locale={zhCN} button={{ autoInsertSpace: false }} theme={familyTheme}>
      <AuthGate />
    </ConfigProvider>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
