import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { LoginForm } from "@/components/auth/LoginForm";
import { SignInError } from "@/lib/sign-in-error";

vi.mock("@/services", () => ({ apiClient: { get: async () => ({ data: { registrationEnabled: false } }) } }));
const signIn = vi.fn();
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ handleSignIn: signIn, isLoading: false }),
}));

beforeEach(() => {
  signIn.mockReset();
  render(<MemoryRouter><LoginForm /></MemoryRouter>);
  fireEvent.change(screen.getByPlaceholderText("Enter your email"), { target: { value: "test@example.com" } });
  fireEvent.change(screen.getByPlaceholderText("Enter your password"), { target: { value: "example123" } });
});

it("blocks submits until the server cooldown expires, then allows a retry", async () => {
  const limited = new SignInError({status: 429, error: {details: {retryAfter: 900}}}, "1");
  expect(limited.code).toBe("RATE_LIMIT_EXCEEDED");
  expect(limited.retryAfter).toBe(1);
  signIn.mockRejectedValueOnce(limited).mockResolvedValueOnce(undefined);
  const button = screen.getByRole("button", { name: "Sign in" });
  fireEvent.click(button);
  await screen.findByText(/Try again in 1s/);
  expect(button).toBeDisabled();
  fireEvent.submit(button.closest("form")!);
  await waitFor(() => expect(button).toBeEnabled(), { timeout: 2500 });
  expect(signIn).toHaveBeenCalledTimes(1);
  fireEvent.click(button);
  await waitFor(() => expect(signIn).toHaveBeenCalledTimes(2));
});

it("keeps an invalid password separate from throttling", async () => {
  signIn.mockRejectedValueOnce(new SignInError({ status: 401, code: "INVALID_EMAIL_OR_PASSWORD" }));
  const button = screen.getByRole("button", { name: "Sign in" });
  fireEvent.click(button);
  await screen.findByText("Invalid email or password");
  expect(button).toBeEnabled();
});

it("hides registration controls when signup is closed", async () => {
  await screen.findByText(/Registration is closed/);
  expect(screen.queryByText(/create.*account/i)).not.toBeInTheDocument();
});
