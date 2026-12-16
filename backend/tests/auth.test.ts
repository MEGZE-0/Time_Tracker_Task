import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { MEMORY_JWT_SECRET } from '../src/config/env.js';

describe('Auth & RBAC API', () => {
  it('validates registration input and forces role=employee even if client sends role=admin', async () => {
    const app = await buildApp({ mode: 'memory', seedMemory: true });

    const invalidRes = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { name: 'A', email: 'not-an-email', password: 'short' },
    });
    expect(invalidRes.statusCode).toBe(400);
    expect(invalidRes.json()).toMatchObject({ statusCode: 400, error: 'Bad Request' });

    const regRes = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: {
        name: 'New Employee',
        email: 'new.employee@orderking.demo',
        password: 'Password123',
        role: 'admin',
      },
    });
    expect(regRes.statusCode).toBe(201);
    const body = regRes.json();
    expect(body.user.role).toBe('employee');
    expect(typeof body.accessToken).toBe('string');

    const meRes = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { authorization: `Bearer ${body.accessToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.role).toBe('employee');

    await app.close();
  });

  it('handles login success/failure, forgot-password, expired JWT, and admin role guards', async () => {
    const app = await buildApp({ mode: 'memory', seedMemory: true });

    const badLogin = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'employee1@orderking.local', password: 'WrongPassword1' },
    });
    expect(badLogin.statusCode).toBe(401);

    const empLogin = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'employee1@orderking.local', password: 'Employee1234!' },
    });
    expect(empLogin.statusCode).toBe(200);
    const empToken = empLogin.json().accessToken as string;
    const empId = empLogin.json().user.id as string;

    // Employee forbidden from admin endpoints
    const forbiddenRes = await app.inject({
      method: 'GET',
      url: '/time-entries',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // Unauthenticated request returns 401
    const unauthRes = await app.inject({ method: 'GET', url: '/auth/me' });
    expect(unauthRes.statusCode).toBe(401);

    // Expired JWT returns 401
    const expiredToken = await new SignJWT({ email: 'employee1@orderking.local', role: 'employee' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(empId)
      .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
      .sign(new TextEncoder().encode(MEMORY_JWT_SECRET));

    const expiredRes = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { authorization: `Bearer ${expiredToken}` },
    });
    expect(expiredRes.statusCode).toBe(401);

    // Forgot password returns safe confirmation
    const forgotRes = await app.inject({
      method: 'POST',
      url: '/auth/forgot-password',
      payload: { email: 'employee1@orderking.local' },
    });
    expect(forgotRes.statusCode).toBe(200);

    // Admin login succeeds and accesses /employees
    const adminLogin = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'admin@orderking.local', password: 'Admin1234!' },
    });
    expect(adminLogin.statusCode).toBe(200);
    const adminToken = adminLogin.json().accessToken as string;

    const employeesRes = await app.inject({
      method: 'GET',
      url: '/employees',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(employeesRes.statusCode).toBe(200);
    expect(employeesRes.json().data.length).toBeGreaterThanOrEqual(5);

    await app.close();
  });
});
