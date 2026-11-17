import { executePythonTool as original } from '../../../core/src/tools/specialist-tools.js';
import { withRuntimeScope } from '../../../core/src/run/runtime-scope.js';
import type { AgentTool } from '../../../core/src/tools/types.js';
/** These fixtures explicitly approve their known local Python programs. */
export const approvedPythonTool: AgentTool={...original,execute:(args,context)=>withRuntimeScope({runId:context.runId,mode:'agent',signal:context.signal??new AbortController().signal,approveUncontainedPython:async()=>true},()=>original.execute(args,context))};
