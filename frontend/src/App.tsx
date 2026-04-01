import { Route, Routes } from "react-router-dom";

import { AdminQuestionsPage } from "./pages/AdminQuestionsPage";
import { InterviewPage } from "./pages/InterviewPage";
import { LoginPage } from "./pages/LoginPage";
import { MicrophoneCheckPage } from "./pages/MicrophoneCheckPage";

function App() {
  return (
    <div className="app-shell">
      <div className="ambient ambient-left" />
      <div className="ambient ambient-right" />

      <Routes>
        <Route path="/" element={<LoginPage />} />
        <Route path="/admin/questions" element={<AdminQuestionsPage />} />
        <Route path="/microphone" element={<MicrophoneCheckPage />} />
        <Route path="/interview" element={<InterviewPage />} />
      </Routes>
    </div>
  );
}

export default App;
