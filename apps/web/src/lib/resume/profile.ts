import { ResumeProfileSchema, type ResumeProfile } from "@/lib/resume/template";

export function loadDefaultResumeProfile(
  env: Record<string, string | undefined> = process.env
): ResumeProfile {
  return ResumeProfileSchema.parse({
    fullName: env.RESUME_PROFILE_NAME || "Candidate Name",
    headline: env.RESUME_PROFILE_HEADLINE || undefined,
    email: env.RESUME_PROFILE_EMAIL || env.SMTP_USER || "candidate@example.com",
    location: env.RESUME_PROFILE_LOCATION || undefined,
    linkedinUrl: env.RESUME_PROFILE_LINKEDIN || undefined,
    githubUrl: env.RESUME_PROFILE_GITHUB || undefined,
  });
}
