import morgan from 'morgan';
import logger from '../config/logger.js';
import env from '../config/env.js';

// Stream connecting Morgan to Winston
const morganStream = {
  write: (message) => {
    logger.http(message.trim());
  },
};

const morganFormat = env.NODE_ENV === 'production'
  ? ':remote-addr - :remote-user [:date[clf]] ":method :url HTTP/:http-version" :status :res[content-length] ":referrer" ":user-agent" - :response-time ms'
  : ':method :url :status :response-time ms - :res[content-length]';

export const httpLogger = morgan(morganFormat, {
  stream: morganStream,
  skip: (req) => req.url === '/api/v1/health' && env.NODE_ENV === 'production',
});

export default httpLogger;
