import * as GitHub from '@alchemy.run/github';
import { Stack, localState } from 'alchemy';
import { Effect } from 'effect';

export default Stack(
  'AlchemyCoolifyRepository',
  {
    state: localState(),
    providers: GitHub.providers(),
  },
  Effect.gen(function* () {
    const repository = yield* GitHub.Repository('Repository', {
      owner: 'lachieh',
      name: 'alchemy-coolify',
      description:
        'Coolify resources for Alchemy v2 with persistent storage and explicit deployments.',
      visibility: 'public',
      allowSquashMerge: true,
      allowMergeCommit: false,
      allowRebaseMerge: false,
      deleteBranchOnMerge: true,
      hasIssues: true,
      hasWiki: false,
      autoInit: false,
    });
    return { url: repository.htmlUrl };
  }),
);
