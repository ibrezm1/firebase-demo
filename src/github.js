const GITHUB_API_BASE = 'https://api.github.com';

async function githubRequest(token, path, options = {}) {
  const response = await fetch(`${GITHUB_API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });

  if (!response.ok) {
    let detail = response.statusText;
    try {
      const errData = await response.json();
      if (errData?.message) detail = errData.message;
    } catch {
      // Ignore JSON parse errors on error responses
    }
    throw new Error(`GitHub API ${response.status}: ${detail}`);
  }

  return response.json();
}

export async function listIssues(token, repo, state = 'all') {
  const items = await githubRequest(
    token,
    `/repos/${repo}/issues?state=${encodeURIComponent(state)}&per_page=30`
  );
  return items.filter((item) => !item.pull_request);
}

export async function createIssue(token, repo, title, body) {
  return githubRequest(token, `/repos/${repo}/issues`, {
    method: 'POST',
    body: JSON.stringify({ title, body }),
  });
}

export async function listIssueComments(token, repo, issueNumber) {
  return githubRequest(
    token,
    `/repos/${repo}/issues/${issueNumber}/comments?per_page=50`
  );
}

export async function createIssueComment(token, repo, issueNumber, body) {
  return githubRequest(token, `/repos/${repo}/issues/${issueNumber}/comments`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
}

export async function updateIssueState(token, repo, issueNumber, state, stateReason) {
  const payload = { state };
  if (stateReason) {
    payload.state_reason = stateReason;
  }
  return githubRequest(token, `/repos/${repo}/issues/${issueNumber}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}
