import { cloudRouting, openWorkspace } from '@/config/edition'
/**
 * LoginForm Component
 * 
 * Handles user authentication using better-auth client.
 * Uses signIn from auth client for authentication.
 * 
 * Requirements: 3.1 - User login with better-auth
 * Requirements: 11.1 - Standardized error handling with ApiResponse format
 */
import { useAuth } from '@/contexts/AuthContext'
import { SignInError } from '@/lib/sign-in-error'
import { LoginCredentials } from '@/types'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { CheckCircle, Eye, EyeOff, Loader2, Workflow } from 'lucide-react'
import { apiClient } from "@/services"
import React, { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router'

/**
 * Maps better-auth error codes to user-friendly messages
 * Maintains ApiResponse format consistency (Requirements 11.1)
 */
const mapAuthError = (error: any): string => {
  // Handle better-auth error codes
  const errorCode = error?.code || error?.message || ''
  
  if (errorCode.includes('INVALID_CREDENTIALS') || errorCode.includes('Invalid credentials')) {
    return 'Invalid email or password'
  }
  if (errorCode.includes('USER_NOT_FOUND') || errorCode.includes('User not found')) {
    return 'No account found with this email'
  }
  if (errorCode.includes('RATE_LIMIT') || errorCode.includes('Too many')) {
    return 'Too many login attempts. Please try again later.'
  }
  if (errorCode.includes('ACCOUNT_DISABLED') || errorCode.includes('disabled')) {
    return 'This account has been disabled'
  }
  if (errorCode.includes('EMAIL_NOT_VERIFIED')) {
    return 'Please verify your email before logging in'
  }
  
  // Default error message
  return error?.message || 'Login failed. Please try again.'
}

export const LoginForm: React.FC = () => {
  const [registrationEnabled, setRegistrationEnabled] = useState<boolean | null>(null)
  useEffect(() => {
    let mounted = true
    apiClient.get<{ registrationEnabled?: boolean }>('/auth/setup-status')
      .then(response => { if (mounted) setRegistrationEnabled(response.data?.registrationEnabled !== false) })
      .catch(() => { if (mounted) setRegistrationEnabled(null) })
    return () => { mounted = false }
  }, [])

  const [showPassword, setShowPassword] = useState(false)
  const [searchParams] = useSearchParams()
  const [showSuccessMessage, setShowSuccessMessage] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [remaining, setRemaining] = useState(0)
  const [retryAt, setRetryAt] = useState(0)
  useEffect(() => {
    if (!retryAt) return
    const interval = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000))
      setRemaining(seconds)
      if (!seconds) setRetryAt(0)
    }, 1000)
    return () => window.clearInterval(interval)
  }, [retryAt])
  const { handleSignIn, isLoading } = useAuth()
  const navigate = useNavigate()

  const form = useForm<LoginCredentials>({
    defaultValues: {
      email: '',
      password: '',
    },
  })

  const clearError = () => setError(null)

  const onSubmit = async (data: LoginCredentials) => {
    if (isSubmitting || isLoading || retryAt > Date.now()) return
    try {
      clearError()
      setIsSubmitting(true)
      await handleSignIn(data.email, data.password)
      if (cloudRouting()) openWorkspace()
      else navigate('/workflows')
    } catch (err) {
      if (err instanceof SignInError && err.status === 429) {
        setRetryAt(Date.now() + err.retryAfter * 1000)
        setRemaining(err.retryAfter)
      } else {
        setError(err instanceof SignInError ? mapAuthError(err) : 'Login failed. Please try again.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  // Combined loading state from auth context and local submission
  const showLoading = isLoading || isSubmitting

  const handleCreateAccount = () => {
    navigate('/register')
  }

  useEffect(() => {
    // Check if user was redirected from registration
    if (searchParams.get('registered') === 'true') {
      setShowSuccessMessage(true)
      // Clear the URL parameter
      const newSearchParams = new URLSearchParams(searchParams)
      newSearchParams.delete('registered')
      navigate({ search: newSearchParams.toString() }, { replace: true })

      // Hide success message after 5 seconds
      setTimeout(() => setShowSuccessMessage(false), 5000)
    }
  }, [searchParams, navigate])

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <div className="flex justify-center mb-4">
            <div className="h-12 w-12 rounded-lg bg-primary flex items-center justify-center">
              <Workflow className="h-6 w-6 text-primary-foreground" />
            </div>
          </div>
          <CardTitle className="text-2xl text-center">Sign in to your account</CardTitle>
          {registrationEnabled === false && <CardDescription className="text-center">Registration is closed. Contact the administrator for access.</CardDescription>}
          {registrationEnabled && <CardDescription className="text-center">
            Or{' '}
            <Link to="/register" className="text-primary underline-offset-4 hover:underline dark:text-indigo-300">
              create a new account
            </Link>
          </CardDescription>}
        </CardHeader>
        <CardContent className="space-y-4">
          {showSuccessMessage && (
            <Alert variant="success">
              <CheckCircle className="h-4 w-4" />
              <AlertDescription>
                Account created successfully! Please sign in with your credentials.
              </AlertDescription>
            </Alert>
          )}

          {(error || remaining > 0) && (
            <Alert variant="destructive">
              <AlertDescription>{remaining > 0 ? `Too many login attempts. Try again in ${remaining}s.` : error}</AlertDescription>
            </Alert>
          )}

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="email"
                rules={{
                  required: 'Email is required',
                  pattern: {
                    value: /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i,
                    message: 'Invalid email address',
                  },
                }}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email address</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        placeholder="Enter your email"
                        autoComplete="email"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="password"
                rules={{
                  required: 'Password is required',
                  minLength: {
                    value: 6,
                    message: 'Password must be at least 6 characters',
                  },
                }}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Password</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Input
                          type={showPassword ? 'text' : 'password'}
                          placeholder="Enter your password"
                          autoComplete="current-password"
                          {...field}
                        />
                        <button
                          type="button"
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-muted-foreground hover:text-foreground"
                          onClick={() => setShowPassword(!showPassword)}
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex items-center justify-end">
                <Link
                  to="/forgot-password"
                  className="text-sm text-primary underline-offset-4 hover:underline dark:text-indigo-300"
                >
                  Forgot your password?
                </Link>
              </div>

              <Button type="submit" className="w-full" disabled={showLoading || remaining > 0}>
                {showLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  'Sign in'
                )}
              </Button>

              {registrationEnabled && <>
              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <Separator />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-card px-2 text-muted-foreground">Or</span>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={handleCreateAccount}
              >
                Create new account
              </Button>
              </>}
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  )
}
