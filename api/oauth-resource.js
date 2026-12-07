import {errorResponse} from '../cloud/backend.js';
import { protectedResource } from '../cloud/mcp-auth.js';

export function GET(request) {
  try {return Response.json(protectedResource(request), {headers:{'Access-Control-Allow-Origin':'*'}});}
  catch(error) {return errorResponse(error);}
}
