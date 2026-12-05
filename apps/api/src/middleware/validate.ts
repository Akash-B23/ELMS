import type { NextFunction, Request, Response } from 'express';
import type { AnyZodObject } from 'zod';

interface ValidationSchemas {
  params?: AnyZodObject;
  query?: AnyZodObject;
  body?: AnyZodObject;
}

export function validateRequest(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (schemas.params) {
      req.params = schemas.params.parse(req.params);
    }
    if (schemas.query) {
      const parsedQuery = schemas.query.parse(req.query);
      req.validatedQuery = parsedQuery;
    }
    if (schemas.body) {
      req.body = schemas.body.parse(req.body);
    }
    next();
  };
}
