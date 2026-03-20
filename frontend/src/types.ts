export type CandidateProfile = {
  name: string;
  major: string;
  age: number;
  student_id: string;
};

export type InterviewHistoryEntry = {
  role: "interviewer" | "candidate" | "analyst";
  content: string;
  timestamp: string;
  kind: string;
};

export type LoginResponse = {
  session_id: string;
  candidate: CandidateProfile;
  next_route: string;
};

export type InterviewStateResponse = {
  session_id: string;
  candidate: CandidateProfile;
  current_prompt: string;
  current_question_type: "direct" | "probe";
  current_question_index: number;
  total_questions: number;
  active_followup_count: number;
  completed: boolean;
  history: InterviewHistoryEntry[];
};

export type AnswerResponse = {
  session: InterviewStateResponse;
  analysis: string | null;
  status_message: string;
};
