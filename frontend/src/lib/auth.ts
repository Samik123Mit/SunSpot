// Optional sign-in with Amazon Cognito (email first, mobile optional). The app works fully without it;
// signing in syncs your sun log, goal and saved spots to DynamoDB across devices.
import { CognitoUserPool, CognitoUser, AuthenticationDetails, CognitoUserAttribute, type CognitoUserSession } from 'amazon-cognito-identity-js'
import { API_URL } from './api'

const POOL = import.meta.env.VITE_USER_POOL_ID as string | undefined
const CLIENT = import.meta.env.VITE_USER_POOL_CLIENT_ID as string | undefined
export const AUTH_ENABLED = !!(POOL && CLIENT)
const pool = AUTH_ENABLED ? new CognitoUserPool({ UserPoolId: POOL!, ClientId: CLIENT! }) : null

export interface AuthUser { email: string; sub: string; token: string }

const userFor = (email: string) => new CognitoUser({ Username: email.trim().toLowerCase(), Pool: pool! })

export function signUp(email: string, password: string, phone?: string, name?: string): Promise<void> {
  return new Promise((res, rej) => {
    if (!pool) return rej(new Error('Sign-in is not configured on this deployment'))
    const attrs = [new CognitoUserAttribute({ Name: 'email', Value: email.trim().toLowerCase() })]
    if (phone?.trim()) attrs.push(new CognitoUserAttribute({ Name: 'phone_number', Value: phone.replace(/[\s-]/g, '') }))
    if (name?.trim()) attrs.push(new CognitoUserAttribute({ Name: 'name', Value: name.trim() }))
    pool.signUp(email.trim().toLowerCase(), password, attrs, [], err => (err ? rej(err) : res()))
  })
}

export function confirm(email: string, code: string): Promise<void> {
  return new Promise((res, rej) => userFor(email).confirmRegistration(code.trim(), true, err => (err ? rej(err) : res())))
}

export function resend(email: string): Promise<void> {
  return new Promise((res, rej) => userFor(email).resendConfirmationCode(err => (err ? rej(err) : res())))
}

const toUser = (s: CognitoUserSession): AuthUser => {
  const p = s.getIdToken().payload
  return { email: p.email, sub: p.sub, token: s.getIdToken().getJwtToken() }
}

export function signIn(email: string, password: string): Promise<AuthUser> {
  return new Promise((res, rej) => {
    if (!pool) return rej(new Error('Sign-in is not configured on this deployment'))
    userFor(email).authenticateUser(new AuthenticationDetails({ Username: email.trim().toLowerCase(), Password: password }), {
      onSuccess: s => res(toUser(s)), onFailure: rej,
    })
  })
}

export function currentUser(): Promise<AuthUser | null> {
  return new Promise(res => {
    const u = pool?.getCurrentUser()
    if (!u) return res(null)
    u.getSession((err: Error | null, s: CognitoUserSession | null) => res(err || !s?.isValid() ? null : toUser(s)))
  })
}

export function signOut() { pool?.getCurrentUser()?.signOut() }

export async function me<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  const r = await fetch(API_URL + '/me' + path, { ...init, headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}`, ...(init?.headers || {}) } })
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
  return r.json()
}

export async function deleteAccount(token: string): Promise<void> {
  await me('', token, { method: 'DELETE' })
  await new Promise<void>((res, rej) => {
    const u = pool?.getCurrentUser()
    if (!u) return res()
    u.getSession((err: Error | null) => (err ? rej(err) : u.deleteUser(e => (e ? rej(e) : res()))))
  })
}
