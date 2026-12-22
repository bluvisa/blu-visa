import { z } from "zod";

// Client-side validation only, for user experience. The server validates
// all input again before any authentication decision (see
// docs/architecture/ADMIN_PANEL_ARCHITECTURE.md, Sections 13 and 5).
export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Enter your email address.")
    .pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Enter your password."),
});

export type LoginInput = z.infer<typeof loginSchema>;
