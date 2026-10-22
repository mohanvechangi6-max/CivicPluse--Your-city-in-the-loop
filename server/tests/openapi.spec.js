import request from 'supertest';
import { expect, test } from '@jest/globals';
import app from '../src/app.js';

test('serves Swagger UI and the OpenAPI document', async () => {
  const ui = await request(app).get('/api/docs/');
  expect(ui.status).toBe(200);
  expect(ui.text).toContain('Swagger UI');

  const spec = await request(app).get('/api/docs/openapi.json');
  expect(spec.status).toBe(200);
  expect(spec.body.openapi).toBe('3.0.3');
  expect(spec.body.paths['/payments/verify']).toBeTruthy();
  expect(spec.body.paths['/issues/{id}/sla']).toBeTruthy();
});
