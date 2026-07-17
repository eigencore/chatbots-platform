import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest } from '../../lib/api-client'
import {
  LoginFormSchema,
  LogoutResponseSchema,
  MeSchema,
  RegisterFormSchema,
  SessionResponseSchema,
  type LoginFormValues,
  type Me,
  type RegisterFormValues,
  type User,
} from './auth.schema'
import { MOCK_ME, isAuthMockMode } from './mock-me'

async function fetchMe(): Promise<Me> {
  return apiRequest('/api/v1/auth/me', { responseSchema: MeSchema, suppressUnauthorizedRedirect: true })
}

async function login(values: LoginFormValues): Promise<User> {
  const parsedValues = LoginFormSchema.parse(values)
  const response = await apiRequest('/api/v1/auth/login', {
    body: parsedValues,
    method: 'POST',
    responseSchema: SessionResponseSchema,
    suppressUnauthorizedRedirect: true,
  })
  return response.user
}

async function register(values: RegisterFormValues): Promise<User> {
  const parsedValues = RegisterFormSchema.parse({ ...values, organizationName: values.organizationName?.trim() || undefined })
  const response = await apiRequest('/api/v1/auth/register', {
    body: parsedValues,
    method: 'POST',
    responseSchema: SessionResponseSchema,
    suppressUnauthorizedRedirect: true,
  })
  return response.user
}

async function logout(): Promise<void> {
  await apiRequest('/api/v1/auth/logout', { method: 'POST', responseSchema: LogoutResponseSchema, suppressUnauthorizedRedirect: true })
}

export function useMe() {
  return useQuery({
    queryFn: isAuthMockMode() ? async () => MOCK_ME : fetchMe,
    queryKey: ['auth', 'me'],
    retry: false,
    staleTime: 1000 * 60,
    enabled: !isAuthMockMode(),
    initialData: isAuthMockMode() ? MOCK_ME : undefined,
  })
}

export function useLogin() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: isAuthMockMode() ? async () => MOCK_ME.user : login,
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['auth', 'me'] }),
  })
}

export function useRegister() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: isAuthMockMode() ? async () => MOCK_ME.user : register,
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['auth', 'me'] }),
  })
}

export function useLogout() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: isAuthMockMode() ? async () => undefined : logout,
    onSuccess: async () => {
      await queryClient.clear()
    },
  })
}
