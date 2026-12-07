import {stripeEvent} from '../cloud/stripe-billing.js';
import {errorResponse} from '../cloud/backend.js';
export default {async fetch(request){
  if(request.method!=='POST')return new Response(null,{status:405});
  try{await stripeEvent(request);return Response.json({received:true});}
  catch(error){return errorResponse(error);}
}};
