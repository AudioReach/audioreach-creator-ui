# Validation Result Autofix Design

## Requirements

- Backend issues may include `fixOptions`; each option represents one backend
  command the user can choose to resolve that issue.
- Use the real backend fix option identifier, `fixOptions[].systemId`.
- Auto Fix is enabled only for rows with one or more executable fix options.
- Clicking Auto Fix opens a dialog for selecting and confirming a fix option.
- If exactly one executable option exists, auto-select it in the dialog.
- The dialog always provides **Cancel** and **Confirm**. Cancel is how the user
  rejects autofix when only one option exists.
- If multiple executable options exist, the user must choose one before
  confirming.
- Options with non-empty `requiredClientInputs` are disabled for the first
  implementation.
- Confirming calls `POST /projects/{projectId}/apply-fix` with the selected
  option's `commandType` and `commandPayload`.
- While the fix is executing, prevent duplicate submission.
- On successful `apply-fix`, remove the original validation row immediately.
- If the successful response includes new issues or warnings, publish those as
  new validation rows after removing the original row.
- Leave the fix staged. Do not auto-commit and do not auto-run Apply.
- On failure or returned blocking issues, publish returned issues to validation
  results and show failure feedback.
- Do not gate the feature on frontend edit/designer mode; backend confirms the
  API can be called in any project mode.
- Out of scope for the first implementation: dynamic forms for
  `requiredClientInputs`, auto-executing a fix without confirmation, generic
  autofix support outside project validation results, and automatic commit.

## Backend Contract

Endpoint from backend Swagger:

```text
POST /arc-api/v1/projects/{projectId}/apply-fix
```

Frontend request body:

```ts
interface ApplyFixRequestDto {
  commandPayload: Record<string, unknown>;
  commandType: string;
}
```

The backend dispatches the chosen validation issue fix command. The fix is staged
like any other edit and takes effect only when the user later commits/applies the
staged changes.

## Selected Approach

Implement autofix as a validation-result feature flow backed by a project API
client.

This keeps UI ownership in `features/validation-result-view`, API access in
`entities/project`, and project/store context in the existing project tab wiring.
It avoids putting feature behavior in `shared/api/http-client.ts` and avoids
making apply/discard own a validation-table interaction.

## Data Model

Update shared API issue types to match the real backend response:

```ts
export interface ApiIssueFixOption {
  commandPayload: Record<string, unknown>;
  commandType: string;
  description: string;
  requiredClientInputs: ApiIssueFixOptionClientInput[];
  systemId: string;
}
```

Update the validation result row shape:

```ts
export interface ValidationResult {
  canAutoFix?: boolean;
  canShowControls?: boolean;
  connectionId?: string;
  errorCode?: string;
  errorDetails?: string;
  fixOptions?: ApiIssueFixOption[];
  id: string;
  message: string;
  moduleInstanceId?: string;
  severity: SeverityType;
  subgraphId?: string;
}
```

`mapIssueToValidationResult` should set `canAutoFix: true` and copy
`fixOptions` when `issue.fixOptions` has at least one entry. It should no longer
use `canShowControls` for backend fix options.

## API Layer

Add a project API function in `entities/project/api/projects-api.ts`:

```ts
export async function applyProjectFix(
  projectId: string,
  request: ApplyFixRequestDto,
): Promise<ApiResult<void>> {
  return httpClient.post<void>(`/projects/${projectId}/apply-fix`, request);
}
```

The endpoint returns an `ApiResult`; callers inspect `issues` using existing
helpers such as `hasBlockingIssues` and `hasIssues`.

## Store Changes

Add a targeted removal action to the validation result slice:

```ts
removeValidationResult: (id: string) => void;
```

Behavior:

- Remove only the matching row.
- Recompute severity counts.
- Clear `selectedRowId` if the removed row was selected.
- Leave search query and severity filters unchanged.

## UI Flow

Pass `projectId` from the project tab factory to `ValidationResultPanel`, then to
`ValidationResultTable`.

Auto Fix button behavior:

- Enabled when `result.fixOptions` has at least one option whose
  `requiredClientInputs` array is empty.
- Disabled when there are no fix options or every option requires client input.
- Clicking opens `FixOptionDialog` for that validation result.

Dialog behavior:

- Display the issue message and error code for context.
- Display each fix option description.
- Disable options with required client inputs and show a short explanation.
- Auto-select the only executable option.
- Keep **Confirm** disabled until an executable option is selected.
- **Cancel** closes the dialog without changing validation results.
- **Confirm** sends the selected option to `applyProjectFix`.

Execution behavior:

1. Set the dialog to pending and disable Cancel/Confirm or at least disable
   Confirm to prevent duplicate execution.
2. Call `applyProjectFix(projectId, {commandType, commandPayload})`.
3. If the result has blocking issues, publish those issues to validation results
   and keep the original row.
4. If the result succeeds without blocking issues, remove the original row.
5. If the success result also contains issues or warnings, map and publish those
   rows after removing the original row.
6. Show success feedback that the fix was staged and still needs Apply/commit.
7. Show failure feedback when the request fails or backend rejects the command.

## Error Handling

- Transport failures should stay in the `ApiResult.issues` path and be displayed
  through validation results where possible.
- Backend 400/403 responses may be synthetic transport issues until the broader
  non-OK response parsing design is implemented; surface the message in a toast
  and publish available issues.
- Required client input options are not sent to the backend in the first
  implementation.

## FSD Boundaries

- `entities/project` owns the `applyProjectFix` API function and DTO.
- `features/validation-result-view` owns the dialog and table interaction.
- `shared/store/tab-store-slices/validation-result-slice.ts` owns generic row
  add/remove state.
- `widgets/start-page/use-project-opener.tsx` passes `projectId` into the
  validation result panel when creating project tabs.
- `shared/api/http-client.ts` remains unaware of validation-result UI behavior.

## Testing

Add tests for:

- `ApiIssueFixOption` mapping uses `systemId` and enables `canAutoFix`.
- `removeValidationResult` removes one row, recomputes counts, and clears row
  selection when needed.
- `applyProjectFix` posts to `/projects/{projectId}/apply-fix` with
  `{commandType, commandPayload}`.
- Auto Fix button opens the dialog and auto-selects a single executable option.
- Multiple executable options require user selection.
- Options with `requiredClientInputs` are disabled.
- Confirming a successful fix removes the original row and leaves Apply/commit
  to the user.
- Confirming a fix with returned issues publishes those issues as validation
  rows after removing the original row when there are no blocking issues.
- Backend failure keeps the original row and shows failure feedback.

## Alignment Check

- The design uses `systemId`, not `id`, matching the real backend response.
- The user always confirms before mutation, and Cancel rejects even a single
  auto-selected option.
- The fix remains staged and is not auto-committed.
- The original row is removed only after successful fix execution.
- Required client inputs are explicitly out of scope and disabled.
- The design keeps API, feature UI, and shared store responsibilities separated.
