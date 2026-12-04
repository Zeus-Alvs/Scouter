export type JobStatus = "pending" | "approved" | "sent" | "interview" | "rejected" | "discarded";

export type ResumeModuleType = "summary" | "experience" | "project" | "education" | "skill_group";

export interface JobApplicationDraft {
  id: string;
  selectedModuleIds: string[];
  emailSubject: string;
  emailBody: string;
  pdfHash: string | null;
  sentAt: string | null;
  followUpAt: string | null;
}

export interface JobRecord {
  id: string;
  source: string;
  url: string;
  company: string;
  title: string;
  description: string;
  contactEmail: string | null;
  matchScore: number | null;
  status: JobStatus;
  metadata: {
    strengths?: string[];
    gaps?: string[];
    application_type?: string;
  } | null;
  scrapedAt: string;
  createdAt: string;
  application: JobApplicationDraft | null;
}

export interface ResumeModuleRecord {
  id: string;
  type: ResumeModuleType;
  title: string;
  contentMd: string;
  tags: string[];
  isActive: boolean;
  sortOrder: number;
}
