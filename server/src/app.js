import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import env from './config/env.js';
import httpLogger from './middlewares/logger.middleware.js';
import globalRateLimiter from './middlewares/rateLimiter.middleware.js';
import { notFoundHandler, errorHandler } from './middlewares/error.middleware.js';
import apiRoutes from './routes/index.js';
import swaggerUi from 'swagger-ui-express';
import openApiDocument from './docs/openapi.js';

const app = express();
app.set('trust proxy', env.TRUST_PROXY_HOPS);

// Security HTTP headers
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

// CORS configuration
const developmentOrigins = env.NODE_ENV === 'production'
  ? []
  : ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:3000'];
const allowedOrigins = [
  env.CLIENT_URL,
  ...env.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean),
  ...developmentOrigins,
];

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile apps, curl, Postman)
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`CORS origin not allowed: ${origin}`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  })
);

// Body parsers & Cookie parser
app.use(express.json({
  limit: '16kb',
  verify: (req, _res, buffer) => {
    if (req.originalUrl.split('?')[0] === '/api/v1/payments/webhook') {
      req.rawBody = Buffer.from(buffer);
    }
  },
}));
app.use(express.urlencoded({ extended: true, limit: '16kb' }));
app.use(cookieParser());

// Request logging (Morgan via Winston)
app.use(httpLogger);

// Global rate limiting
app.use(globalRateLimiter);

// Root informational route
app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Civic Issue Reporting & Resolution Tracker API',
    version: 'v1',
    docs: '/api/docs',
  });
});

// Swagger UI is served locally; allow its inline bootstrap script only on this docs path.
app.use('/api/docs', (_req, res, next) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'"
  );
  next();
});
app.get('/api/docs/openapi.json', (_req, res) => res.json(openApiDocument));
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument, { explorer: true }));

// API Routes mounted under /api/v1
app.use('/api/v1', apiRoutes);

// 404 Handler for undefined routes
app.use(notFoundHandler);

// Centralized Global Error Handler
app.use(errorHandler);

export default app;
