import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db, googleProvider } from './firebase';
import {
  createIssue,
  createIssueComment,
  listIssueComments,
  listIssues,
  updateIssueState,
} from './github';

const PERMISSIONS_COLLECTION = 'user_permissions';
const SECRETS_COLLECTION = 'user_secrets';

function formatTimestamp(ts) {
  if (!ts) return 'pending...';
  if (typeof ts.toDate === 'function') {
    return ts.toDate().toLocaleString();
  }
  return String(ts);
}

function normalizeCollectionList(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === 'string' && item.trim() !== '');
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  const [permissions, setPermissions] = useState(null);
  const [permissionsLoading, setPermissionsLoading] = useState(false);
  const [permissionsError, setPermissionsError] = useState(null);
  const [selectedCollection, setSelectedCollection] = useState('');

  const [itemText, setItemText] = useState('');
  const [items, setItems] = useState([]);
  const [dbBusy, setDbBusy] = useState(false);

  const [githubSecret, setGithubSecret] = useState(null);
  const [secretsLoading, setSecretsLoading] = useState(false);
  const [secretsError, setSecretsError] = useState(null);

  const [issueFilter, setIssueFilter] = useState('open');
  const [issues, setIssues] = useState([]);
  const [issuesLoading, setIssuesLoading] = useState(false);
  const [selectedIssue, setSelectedIssue] = useState(null);
  const [comments, setComments] = useState([]);
  const [commentsLoading, setCommentsLoading] = useState(false);

  const [newIssueTitle, setNewIssueTitle] = useState('');
  const [newIssueBody, setNewIssueBody] = useState('');
  const [commentText, setCommentText] = useState('');
  const [githubBusy, setGithubBusy] = useState(false);

  const [logs, setLogs] = useState([]);

  const addLog = useCallback((level, message) => {
    const time = new Date().toLocaleTimeString();
    setLogs((prev) => [{ id: `${Date.now()}-${Math.random()}`, time, level, message }, ...prev].slice(0, 25));
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        addLog('info', `Signed in as ${currentUser.email} (${currentUser.uid})`);
      } else {
        setPermissions(null);
        setPermissionsError(null);
        setSelectedCollection('');
        setItems([]);
        setGithubSecret(null);
        setSecretsError(null);
        setIssues([]);
        setSelectedIssue(null);
        setComments([]);
        addLog('info', 'Auth state: signed out');
      }
    });
    return () => unsubscribe();
  }, [addLog]);

  useEffect(() => {
    if (!user?.email) {
      setPermissions(null);
      setPermissionsLoading(false);
      return undefined;
    }

    const emailKey = user.email.toLowerCase();
    setPermissionsLoading(true);
    setPermissionsError(null);

    const permRef = doc(db, PERMISSIONS_COLLECTION, emailKey);
    const unsubscribe = onSnapshot(
      permRef,
      (snap) => {
        setPermissionsLoading(false);
        if (!snap.exists()) {
          setPermissions(null);
          addLog('error', `No document found in "${PERMISSIONS_COLLECTION}/${emailKey}"`);
          return;
        }
        const data = snap.data();
        const readList = normalizeCollectionList(data.read);
        const writeList = normalizeCollectionList(data.write);
        setPermissions({
          username: data.username || emailKey,
          read: readList,
          write: writeList,
        });
        addLog(
          'success',
          `Loaded permissions for ${data.username || emailKey} (read: ${readList.length}, write: ${writeList.length})`
        );
      },
      (error) => {
        setPermissionsLoading(false);
        setPermissions(null);
        setPermissionsError(error.message);
        addLog('error', `Permissions check failed (${error.code || 'unknown'}): ${error.message}`);
      }
    );

    return () => unsubscribe();
  }, [user, addLog]);

  useEffect(() => {
    if (!user?.email || !permissions) {
      setGithubSecret(null);
      setSecretsLoading(false);
      return undefined;
    }

    const emailKey = user.email.toLowerCase();
    setSecretsLoading(true);
    setSecretsError(null);

    const secretRef = doc(db, SECRETS_COLLECTION, emailKey);
    const unsubscribe = onSnapshot(
      secretRef,
      (snap) => {
        setSecretsLoading(false);
        if (!snap.exists()) {
          setGithubSecret(null);
          addLog('info', `No "${SECRETS_COLLECTION}/${emailKey}" document configured`);
          return;
        }
        const data = snap.data();
        const token = typeof data.githubToken === 'string' ? data.githubToken.trim() : '';
        const repo = typeof data.githubRepo === 'string' ? data.githubRepo.trim() : '';
        setGithubSecret({ githubToken: token, githubRepo: repo });
        if (token && repo) {
          addLog('success', `Loaded GitHub secret for repo "${repo}"`);
        } else {
          addLog('error', `"${SECRETS_COLLECTION}/${emailKey}" is missing githubToken or githubRepo`);
        }
      },
      (error) => {
        setSecretsLoading(false);
        setGithubSecret(null);
        setSecretsError(error.message);
        addLog('error', `GitHub secret load failed (${error.code || 'unknown'}): ${error.message}`);
      }
    );

    return () => unsubscribe();
  }, [user, permissions, addLog]);

  const availableCollections = useMemo(() => {
    if (!permissions) return [];
    return Array.from(new Set([...permissions.read, ...permissions.write]));
  }, [permissions]);

  useEffect(() => {
    if (availableCollections.length === 0) {
      setSelectedCollection('');
      return;
    }
    if (!availableCollections.includes(selectedCollection)) {
      setSelectedCollection(availableCollections[0]);
    }
  }, [availableCollections, selectedCollection]);

  const canReadSelected = Boolean(
    selectedCollection && permissions?.read.includes(selectedCollection)
  );
  const canWriteSelected = Boolean(
    selectedCollection && permissions?.write.includes(selectedCollection)
  );

  useEffect(() => {
    if (!user || !selectedCollection || !canReadSelected) {
      setItems([]);
      return undefined;
    }

    const q = query(collection(db, selectedCollection), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const nextItems = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        }));
        setItems(nextItems);
        addLog('info', `Firestore synced ${nextItems.length} item(s) from "${selectedCollection}"`);
      },
      (error) => {
        addLog('error', `Firestore listener error (${error.code || 'unknown'}): ${error.message}`);
      }
    );

    return () => unsubscribe();
  }, [user, selectedCollection, canReadSelected, addLog]);

  const refreshIssues = useCallback(async () => {
    if (!githubSecret?.githubToken || !githubSecret?.githubRepo) return;
    setIssuesLoading(true);
    try {
      const data = await listIssues(githubSecret.githubToken, githubSecret.githubRepo, issueFilter);
      setIssues(data);
      setSelectedIssue((prev) => {
        if (!prev) return data[0] || null;
        return data.find((i) => i.number === prev.number) || data[0] || null;
      });
      addLog('info', `Loaded ${data.length} ${issueFilter} issue(s) from ${githubSecret.githubRepo}`);
    } catch (error) {
      addLog('error', error.message);
    } finally {
      setIssuesLoading(false);
    }
  }, [githubSecret, issueFilter, addLog]);

  useEffect(() => {
    if (githubSecret?.githubToken && githubSecret?.githubRepo) {
      refreshIssues();
    } else {
      setIssues([]);
      setSelectedIssue(null);
      setComments([]);
    }
  }, [githubSecret, issueFilter, refreshIssues]);

  const refreshComments = useCallback(async (issueNumber) => {
    if (!githubSecret?.githubToken || !githubSecret?.githubRepo || !issueNumber) return;
    setCommentsLoading(true);
    try {
      const data = await listIssueComments(
        githubSecret.githubToken,
        githubSecret.githubRepo,
        issueNumber
      );
      setComments(data);
    } catch (error) {
      addLog('error', error.message);
    } finally {
      setCommentsLoading(false);
    }
  }, [githubSecret, addLog]);

  useEffect(() => {
    if (selectedIssue?.number) {
      refreshComments(selectedIssue.number);
    } else {
      setComments([]);
    }
  }, [selectedIssue?.number, refreshComments]);

  const handleSignIn = async () => {
    setAuthBusy(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      addLog('success', `Google sign-in succeeded for ${result.user.email}`);
    } catch (error) {
      addLog('error', `Google sign-in failed (${error.code || 'unknown'}): ${error.message}`);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOut(auth);
      addLog('info', 'Signed out successfully');
    } catch (error) {
      addLog('error', `Sign-out failed (${error.code || 'unknown'}): ${error.message}`);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAddItem = async (e) => {
    e.preventDefault();
    const trimmed = itemText.trim();
    if (!trimmed || !user || !selectedCollection || !canWriteSelected) return;

    setDbBusy(true);
    try {
      const docRef = await addDoc(collection(db, selectedCollection), {
        text: trimmed,
        uid: user.uid,
        authorName: permissions?.username || user.email || 'Anonymous',
        createdAt: serverTimestamp(),
      });
      setItemText('');
      addLog('success', `Added doc ${docRef.id} to "${selectedCollection}"`);
    } catch (error) {
      addLog('error', `Firestore write failed (${error.code || 'unknown'}): ${error.message}`);
    } finally {
      setDbBusy(false);
    }
  };

  const handleDeleteItem = async (id) => {
    if (!selectedCollection || !canWriteSelected) return;
    try {
      await deleteDoc(doc(db, selectedCollection, id));
      addLog('info', `Deleted doc ${id} from "${selectedCollection}"`);
    } catch (error) {
      addLog('error', `Firestore delete failed (${error.code || 'unknown'}): ${error.message}`);
    }
  };

  const handleCreateIssue = async (e) => {
    e.preventDefault();
    const title = newIssueTitle.trim();
    if (!title || !githubSecret?.githubToken || !githubSecret?.githubRepo) return;

    const actor = permissions?.username || user?.email || 'unknown';
    const body = `${newIssueBody.trim()}\n\n---\nSubmitted by: \`${actor}\``.trim();

    setGithubBusy(true);
    try {
      const created = await createIssue(
        githubSecret.githubToken,
        githubSecret.githubRepo,
        title,
        body
      );
      setNewIssueTitle('');
      setNewIssueBody('');
      addLog('success', `Created pending transaction issue #${created.number}`);
      if (issueFilter !== 'open' && issueFilter !== 'all') {
        setIssueFilter('open');
      } else {
        await refreshIssues();
      }
      setSelectedIssue(created);
    } catch (error) {
      addLog('error', error.message);
    } finally {
      setGithubBusy(false);
    }
  };

  const handlePostComment = async (e) => {
    e.preventDefault();
    const text = commentText.trim();
    if (!text || !selectedIssue || !githubSecret?.githubToken || !githubSecret?.githubRepo) return;

    const actor = permissions?.username || user?.email || 'unknown';
    const body = `${text}\n\n— \`${actor}\``;

    setGithubBusy(true);
    try {
      await createIssueComment(
        githubSecret.githubToken,
        githubSecret.githubRepo,
        selectedIssue.number,
        body
      );
      setCommentText('');
      addLog('success', `Posted comment on issue #${selectedIssue.number}`);
      await refreshComments(selectedIssue.number);
    } catch (error) {
      addLog('error', error.message);
    } finally {
      setGithubBusy(false);
    }
  };

  const handleApproveIssue = async () => {
    if (!selectedIssue || !githubSecret?.githubToken || !githubSecret?.githubRepo) return;
    const actor = permissions?.username || user?.email || 'unknown';

    setGithubBusy(true);
    try {
      await createIssueComment(
        githubSecret.githubToken,
        githubSecret.githubRepo,
        selectedIssue.number,
        `Approved by \`${actor}\`.`
      );
      await updateIssueState(
        githubSecret.githubToken,
        githubSecret.githubRepo,
        selectedIssue.number,
        'closed',
        'completed'
      );
      addLog('success', `Approved & closed issue #${selectedIssue.number}`);
      await refreshIssues();
      await refreshComments(selectedIssue.number);
    } catch (error) {
      addLog('error', error.message);
    } finally {
      setGithubBusy(false);
    }
  };

  return (
    <main className="container">
      <header className="header">
        <h1>Firebase Auth + Firestore Demo</h1>
        <p className="subtitle">
          Project: <code>{import.meta.env.VITE_FIREBASE_PROJECT_ID || 'not configured'}</code> · Target: <code>ibrezm1.github.io/firebase-demo</code>
        </p>
      </header>

      <section className="card">
        <h2>1. Google Authentication</h2>
        {!authReady ? (
          <p className="muted">Checking auth session...</p>
        ) : user ? (
          <div className="user-row">
            <div className="user-info">
              {user.photoURL && (
                <img className="avatar" src={user.photoURL} alt={user.displayName || 'User'} referrerPolicy="no-referrer" />
              )}
              <div>
                <div className="user-name">{user.displayName || 'Signed-in User'}</div>
                <div className="muted">{user.email}</div>
                <div className="uid">UID: <code>{user.uid}</code></div>
              </div>
            </div>
            <button type="button" className="btn btn-secondary" onClick={handleSignOut} disabled={authBusy}>
              {authBusy ? 'Signing out...' : 'Sign out'}
            </button>
          </div>
        ) : (
          <div className="auth-prompt">
            <p className="muted">Sign in with Google to load your permissions and access Firestore.</p>
            <button type="button" className="btn btn-primary" onClick={handleSignIn} disabled={authBusy}>
              {authBusy ? 'Opening popup...' : 'Sign in with Google'}
            </button>
          </div>
        )}
      </section>

      <section className="card">
        <h2>2. Cloud Firestore Access {selectedCollection ? `(${selectedCollection})` : ''}</h2>
        {!user ? (
          <p className="muted">Sign in above to check your Firestore permissions.</p>
        ) : permissionsLoading ? (
          <p className="muted">Loading permissions from <code>{PERMISSIONS_COLLECTION}</code>...</p>
        ) : permissionsError ? (
          <div className="banner banner-error">
            Unable to load permissions: {permissionsError}
          </div>
        ) : availableCollections.length === 0 ? (
          <div className="banner banner-error">
            <strong>Access Denied:</strong> <code>{user.email}</code> has no read or write collections configured in <code>{PERMISSIONS_COLLECTION}</code>.
          </div>
        ) : (
          <>
            <div className="collection-bar">
              <label htmlFor="collection-select" className="collection-label">
                Collection:
              </label>
              <select
                id="collection-select"
                className="collection-select"
                value={selectedCollection}
                onChange={(e) => setSelectedCollection(e.target.value)}
              >
                {availableCollections.map((colName) => (
                  <option key={colName} value={colName}>
                    {colName}
                  </option>
                ))}
              </select>
              <div className="perm-badges">
                <span className={`badge ${canReadSelected ? 'badge-allow' : 'badge-deny'}`}>
                  Read: {canReadSelected ? 'Allowed' : 'Denied'}
                </span>
                <span className={`badge ${canWriteSelected ? 'badge-allow' : 'badge-deny'}`}>
                  Write: {canWriteSelected ? 'Allowed' : 'Denied'}
                </span>
              </div>
            </div>

            {canWriteSelected ? (
              <form className="item-form" onSubmit={handleAddItem}>
                <input
                  type="text"
                  placeholder={`Write a test note to save in "${selectedCollection}"...`}
                  value={itemText}
                  onChange={(e) => setItemText(e.target.value)}
                  disabled={dbBusy}
                />
                <button type="submit" className="btn btn-primary" disabled={dbBusy || !itemText.trim()}>
                  {dbBusy ? 'Saving...' : 'Add Item'}
                </button>
              </form>
            ) : (
              <p className="banner banner-warn">
                Read-only access: <code>{permissions?.username}</code> does not have write permission for <code>{selectedCollection}</code>.
              </p>
            )}

            {!canReadSelected ? (
              <p className="muted">
                Read access is disabled for <code>{selectedCollection}</code> (write-only).
              </p>
            ) : items.length === 0 ? (
              <p className="muted">No items yet in <code>{selectedCollection}</code>.</p>
            ) : (
              <ul className="item-list">
                {items.map((item) => (
                  <li key={item.id} className="item-row">
                    <div>
                      <div className="item-text">{item.text}</div>
                      <div className="item-meta">
                        by {item.authorName || item.uid} · {formatTimestamp(item.createdAt)}
                      </div>
                    </div>
                    {canWriteSelected && (
                      <button
                        type="button"
                        className="btn btn-danger"
                        onClick={() => handleDeleteItem(item.id)}
                      >
                        Delete
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section className="card">
        <div className="log-header">
          <h2>3. GitHub Transaction Issues</h2>
          {githubSecret?.githubRepo && (
            <button
              type="button"
              className="btn btn-link"
              onClick={refreshIssues}
              disabled={issuesLoading}
            >
              {issuesLoading ? 'Refreshing...' : 'Refresh'}
            </button>
          )}
        </div>

        {!user || !permissions ? (
          <p className="muted">Sign in with an allowlisted account to load GitHub transaction issues.</p>
        ) : secretsLoading ? (
          <p className="muted">Loading GitHub config from <code>{SECRETS_COLLECTION}</code>...</p>
        ) : secretsError ? (
          <div className="banner banner-error">Unable to load GitHub config: {secretsError}</div>
        ) : !githubSecret?.githubToken || !githubSecret?.githubRepo ? (
          <p className="muted">
            Add <code>githubToken</code> and <code>githubRepo</code> to{' '}
            <code>{SECRETS_COLLECTION}/{user.email.toLowerCase()}</code> in Firestore to enable GitHub transaction issues.
          </p>
        ) : (
          <>
            <p className="subtitle gh-repo-line">
              Repo: <code>{githubSecret.githubRepo}</code> · Open = Pending Approval · Closed = Approved
            </p>

            <form className="gh-create-form" onSubmit={handleCreateIssue}>
              <input
                type="text"
                placeholder="New transaction title..."
                value={newIssueTitle}
                onChange={(e) => setNewIssueTitle(e.target.value)}
                disabled={githubBusy}
              />
              <textarea
                rows={2}
                placeholder="Transaction details (optional)..."
                value={newIssueBody}
                onChange={(e) => setNewIssueBody(e.target.value)}
                disabled={githubBusy}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={githubBusy || !newIssueTitle.trim()}
              >
                {githubBusy ? 'Submitting...' : 'Create Pending Entry'}
              </button>
            </form>

            <div className="tab-row">
              {[
                { key: 'open', label: 'Pending (Open)' },
                { key: 'closed', label: 'Approved (Closed)' },
                { key: 'all', label: 'All' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={`btn tab-btn ${issueFilter === tab.key ? 'tab-active' : ''}`}
                  onClick={() => setIssueFilter(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {issuesLoading ? (
              <p className="muted">Loading issues...</p>
            ) : issues.length === 0 ? (
              <p className="muted">No {issueFilter === 'all' ? '' : issueFilter} issues found.</p>
            ) : (
              <ul className="item-list">
                {issues.map((issue) => (
                  <li
                    key={issue.id}
                    className={`item-row issue-row ${selectedIssue?.number === issue.number ? 'issue-selected' : ''}`}
                    onClick={() => setSelectedIssue(issue)}
                  >
                    <div>
                      <div className="item-text">
                        #{issue.number} · {issue.title}
                      </div>
                      <div className="item-meta">
                        {issue.comments} comment(s) · updated {new Date(issue.updated_at).toLocaleString()}
                      </div>
                    </div>
                    <span className={`badge ${issue.state === 'open' ? 'badge-pending' : 'badge-allow'}`}>
                      {issue.state === 'open' ? 'Pending Approval' : 'Approved'}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {selectedIssue && (
              <div className="issue-detail">
                <div className="issue-detail-header">
                  <div>
                    <strong>
                      #{selectedIssue.number} {selectedIssue.title}
                    </strong>
                    <div className="item-meta">
                      <a href={selectedIssue.html_url} target="_blank" rel="noreferrer">
                        View on GitHub
                      </a>
                    </div>
                  </div>
                  {selectedIssue.state === 'open' && (
                    <button
                      type="button"
                      className="btn btn-approve"
                      onClick={handleApproveIssue}
                      disabled={githubBusy}
                    >
                      {githubBusy ? 'Approving...' : 'Approve & Close'}
                    </button>
                  )}
                </div>

                {selectedIssue.body && <pre className="issue-body">{selectedIssue.body}</pre>}

                <div className="comments-section">
                  <h3>Comments ({comments.length})</h3>
                  {commentsLoading ? (
                    <p className="muted">Loading comments...</p>
                  ) : comments.length === 0 ? (
                    <p className="muted">No comments yet.</p>
                  ) : (
                    <ul className="comment-list">
                      {comments.map((comment) => (
                        <li key={comment.id} className="comment-item">
                          <div className="item-meta">
                            {comment.user?.login || 'github'} · {new Date(comment.created_at).toLocaleString()}
                          </div>
                          <div className="comment-body">{comment.body}</div>
                        </li>
                      ))}
                    </ul>
                  )}

                  <form className="comment-form" onSubmit={handlePostComment}>
                    <textarea
                      rows={2}
                      placeholder={`Add a comment to #${selectedIssue.number}...`}
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      disabled={githubBusy}
                    />
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={githubBusy || !commentText.trim()}
                    >
                      {githubBusy ? 'Posting...' : 'Post Comment'}
                    </button>
                  </form>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <section className="card">
        <div className="log-header">
          <h2>4. Event & Diagnostics Log</h2>
          {logs.length > 0 && (
            <button type="button" className="btn btn-link" onClick={() => setLogs([])}>
              Clear
            </button>
          )}
        </div>
        {logs.length === 0 ? (
          <p className="muted">No events recorded yet.</p>
        ) : (
          <ul className="log-list">
            {logs.map((entry) => (
              <li key={entry.id} className={`log-entry log-${entry.level}`}>
                <span className="log-time">{entry.time}</span>
                <span className="log-msg">{entry.message}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
