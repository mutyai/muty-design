import { savePreviewPage, artworkSchema, artworkAsset, hostOutline, studioAction, readWorkflow, finishWorkflow, importWorkflowPhoto, saveWorkflowPage } from './studio.js';
import {membershipSummary} from './entitlements.js';
import { z } from 'zod';
import {
  searchTemplates, listWorks, getWork, newWork, saveWork,
  requestUpload, resolveAssets, templateId, CloudError, workId, assetId,
} from './backend.js';

const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const outlineTiming=z.object({
  readMs:count,modelMs:count.optional(),browserBeforeSaveMs:count,
  codex:z.object({
    processMs:count,turnMs:count.optional(),answerMs:count.optional(),completedMs:count.optional(),
    completedSearches:count,timeoutRetries:count,reconnectMs:z.array(count).max(16).optional(),fallbackMs:count.optional(),
  }).optional().catch(undefined),
});

const workflowAddress=z.object({workId,jobId:workId});

// Both host tools and HTTP clients return exactly the same workflow result.
export const workflowResultInput=workflowAddress.extend({
  revision:z.number().int().nonnegative(),outline:hostOutline.optional(),timing:outlineTiming.optional().catch(undefined),
  artworkSourceIds:z.array(assetId.nullable()).max(30).optional(),artwork:z.array(artworkSchema).max(30).optional(),artworkAssets:z.array(artworkAsset).max(30).optional(),
  canvases:z.array(z.record(z.string(),z.unknown())).max(30).optional(),text:z.string().max(5000).optional(),error:z.string().max(500).optional(),
});

export async function workspaceAction(user,action,payload,signal){
  let data;
  switch (action) {
    case 'membership': data=await membershipSummary(user);break;
    case 'billing_confirm': data=await (await import('./stripe-billing.js')).confirmCheckout(user,payload);break;
    case 'billing_link': data=await (await import('./stripe-billing.js')).billingLink(user,payload);break;
    case 'platform_generate': data=await (await import('./hosted-ai.js')).generateForMember(user,payload,signal);break;
    case 'workflow_read': {
      const {workId:id,jobId}=workflowAddress.parse(payload);
      data=await readWorkflow(user,id,jobId);
      break;
    }
    case 'workflow_import_photo': {
      const input=workflowAddress.extend({
        revision:z.number().int().nonnegative(),page:z.number().int().min(0).max(29),
        candidates:z.array(z.unknown()).max(2),
      }).parse(payload);
      data=await importWorkflowPhoto(user,input);
      break;
    }
    case 'workflow_finish': {
      const result=workflowResultInput.parse(payload);
      data=await finishWorkflow(user,result);
      break;
    }
    case 'workflow_save_page': {
      if(payload.preview===true){
        data=await savePreviewPage(user,workflowAddress.extend({
          revision:count,page:z.number().int().min(0).max(29),canvas:z.record(z.string(),z.unknown()),elapsedMs:count,
        }).parse(payload));
        break;
      }
      const input=workflowAddress.extend({
        revision:count,page:z.number().int().min(0).max(29),canvas:z.record(z.string(),z.unknown()),
        useEditorialLayout:z.boolean(),
        preparation:z.object({
          artwork:z.array(artworkSchema).max(30),assets:z.array(artworkAsset).max(30),
          sourceIds:z.array(assetId.nullable()).max(30),includeArtwork:z.boolean(),
        }).optional(),
      }).parse(payload);
      data=await saveWorkflowPage(user,input);
      break;
    }
    case 'account_profile': data=await user.updateDisplayName(z.object({name:z.string().trim().min(1).max(80)}).parse(payload).name);break;
    case 'studio': data = await studioAction(user,payload?.action,payload?.args||{}); break;
    case 'templates': data = await searchTemplates(payload || {}); break;
    case 'works': data = await listWorks(user); break;
    case 'work': data = await getWork(user, payload?.id); break;
    case 'new': data = await newWork(user, z.object({ templateId: templateId.optional() }).parse(payload || {})); break;
    case 'save': data = await saveWork(user, payload); break;
    case 'upload': data = await requestUpload(user, payload); break;
    case 'assets': data = await resolveAssets(user, payload?.refs); break;
    default: throw new CloudError(404, 'Unknown workspace operation.');
  }
  return data;
}
