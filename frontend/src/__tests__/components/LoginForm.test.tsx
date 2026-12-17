import { SignInError } from '@/lib/sign-in-error'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { SignInError } from '@/lib/sign-in-error'
import { LoginForm } from '@/components/auth/LoginForm'
import { useAuth } from '@/contexts/AuthContext'

vi.mock('@/services', () => ({
  apiClient: { get: vi.fn().mockResolvedValue({ data: { registrationEnabled: false } }) },
}))

// Mock the auth context
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: vi.fn(),
}))

const mockHandleSignIn = vi.fn()

const renderLoginForm = async () => {
  render(
    <MemoryRouter>
      <LoginForm />
    </MemoryRouter>
  )
  await screen.findByText(/registration is closed/i)
}

describe('LoginForm', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue({
      handleSignIn: mockHandleSignIn,
      handleSignUp: vi.fn(),
      handleSignOut: vi.fn(),
      isLoading: false,
      user: null,
      session: null,
      isAuthenticated: false,
      sessionExpired: false,
      refetchSession: vi.fn(),
      clearSessionExpired: vi.fn(),
    })
    vi.clearAllMocks()
  })

  it('should render login form', async () => {
    await renderLoginForm()
    
    expect(screen.getByText('Sign in to your account')).toBeInTheDocument()
    expect(screen.getByLabelText('Email address')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Enter your password')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('should show validation errors for empty fields', async () => {
    await renderLoginForm()
    
    const submitButton = screen.getByRole('button', { name: 'Sign in' })
    fireEvent.click(submitButton)

    await waitFor(() => {
      expect(screen.getByText('Email is required')).toBeInTheDocument()
      expect(screen.getByText('Password is required')).toBeInTheDocument()
    })
  })

  it('should have email validation pattern', async () => {
    // This test verifies the email field has validation rules
    // The actual validation is handled by react-hook-form
    await renderLoginForm()
    
    const emailInput = screen.getByLabelText('Email address')
    expect(emailInput).toHaveAttribute('type', 'email')
  })

  it('should call handleSignIn function with correct credentials', async () => {
    await renderLoginForm()
    
    const emailInput = screen.getByLabelText('Email address')
    const passwordInput = screen.getByPlaceholderText('Enter your password')
    const submitButton = screen.getByRole('button', { name: 'Sign in' })
    
    fireEvent.change(emailInput, { target: { value: 'test@example.com' } })
    fireEvent.change(passwordInput, { target: { value: 'password123' } })
    fireEvent.click(submitButton)

    await waitFor(() => {
      expect(mockHandleSignIn).toHaveBeenCalledWith('test@example.com', 'password123')
    })
  })

  const submitLogin = async () => {
    await renderLoginForm()
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'test@example.com' } })
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), { target: { value: 'password123' } })
    const button = screen.getByRole('button', { name: 'Sign in' })
    fireEvent.click(button)
    return button
  }

  it('allows immediate correction after a 401 even when response headers mention a reset', async () => {
    mockHandleSignIn.mockRejectedValueOnce(new SignInError({ status: 401 }, '900'))
    const button = await submitLogin()
    expect(await screen.findByText('Invalid email or password')).toBeVisible()
    expect(screen.queryByText(/Try again in/)).not.toBeInTheDocument()
    expect(button).toBeEnabled()
    fireEvent.click(button)
    await waitFor(() => expect(mockHandleSignIn).toHaveBeenCalledTimes(2))
  })

  it('disables sign-in for the actual cooldown sent with a 429', async () => {
    mockHandleSignIn.mockRejectedValueOnce(new SignInError({ status: 429 }, '37'))
    const button = await submitLogin()
    expect(await screen.findByText(/Try again in 37s/)).toBeVisible()
    expect(button).toBeDisabled()
  })

  it('should show loading state when submitting', async () => {
    vi.mocked(useAuth).mockReturnValue({
      handleSignIn: mockHandleSignIn,
      handleSignUp: vi.fn(),
      handleSignOut: vi.fn(),
      isLoading: true,
      user: null,
      session: null,
      isAuthenticated: false,
      sessionExpired: false,
      refetchSession: vi.fn(),
      clearSessionExpired: vi.fn(),
    })

    await renderLoginForm()
    
    const submitButton = screen.getByRole('button', { name: /signing in/i })
    expect(submitButton).toBeDisabled()
  })
})
