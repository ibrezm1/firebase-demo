import { useEffect, useMemo, useState } from 'react';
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

const PERMISSIONS_COLLECTION = 'user_permissions';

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
  const [logs, setLogs] = useState([]);

  const addLog = (level, message) => {
    const time = new Date().toLocaleTimeString();
    setLogs((prev) => [{ id: `${Date.now()}-${Math.random()}`, time, level, message }, ...prev].slice(0, 20));
  };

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
        addLog('info', 'Auth state: signed out');
      }
    });
    return () => unsubscribe();
  }, []);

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
  }, [user]);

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
  }, [user, selectedCollection, canReadSelected]);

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
          <h2>3. Event & Diagnostics Log</h2>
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
