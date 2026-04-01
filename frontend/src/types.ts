export type CandidateProfile = {
  username: string;
  name: string;
  major: string;
  age: number;
  student_id: string;
  gender: "male" | "female" | "other";
  education_level: "undergraduate" | "graduate";
};

export type InterviewProjectOption = {
  project_name: string;
};

export type QuestionType = "direct" | "probe";

export type AdminQuestion = {
  id: number;
  project_name: string;
  question_order: number;
  question_content: string;
  question_type: QuestionType;
  followup_count: number;
  question_focus: string;
};

export type CreateQuestionPayload = {
  project_name: string;
  question_order: number;
  question_content: string;
  question_type: QuestionType;
  followup_count: number;
  question_focus: string;
};

export type UpdateQuestionPayload = Partial<CreateQuestionPayload>;

export type AdminLoginResponse = {
  token: string;
};

export type ProjectImportResponse = {
  project_name: string;
  imported_count: number;
};

export type AsrTaskResponse = {
  task_id: string;
  status: "queued" | "running" | "succeeded" | "failed";
  text: string;
  error: string;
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
  project_name: string;
  next_route: string;
};

export type LoginRequestPayload = {
  username: string;
  password: string;
  project_name: string;
};

export type RegisterRequestPayload = CandidateProfile & {
  password: string;
};

export type RegisterResponse = {
  success: boolean;
  message: string;
};

export type InterviewStateResponse = {
  session_id: string;
  candidate: CandidateProfile;
  current_prompt: string;
  current_question_type: "direct" | "probe";
  current_question_index: number;
  total_questions: number;
  active_followup_count: number;
  current_answer: string;
  can_go_previous: boolean;
  can_go_next: boolean;
  question_completion: boolean[];
  completed: boolean;
  history: InterviewHistoryEntry[];
  project_name: string;
};

export type AnswerResponse = {
  session: InterviewStateResponse;
  analysis: string | null;
  status_message: string;
};
