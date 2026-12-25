import { GridFSBucket, MongoClient, type Db } from 'mongodb';
import type { ContentType, DataSource, Entry, Form, Menu, Page, Post, Role, Settings, Template, Theme } from '@ologic/shared';

export interface UserDoc { _id: string; name: string; email: string; role: Role; passwordHash: string; createdAt: string; lastLoginAt: string | null }
export interface SessionDoc { _id: string; userId: string; expiresAt: Date }
export interface RevisionDoc { _id: string; pageId: string; content: Page['draft']; publishedAt: string; by: string }
export interface SubmissionDoc { _id: string; formId: string; values: Record<string, unknown>; page: string; createdAt: string }

export type Store = ReturnType<typeof createStore>;

export function createStore(db: Db) {
  return {
    db,
    settings: db.collection<Settings>('settings'),
    pages: db.collection<Page>('pages'),
    posts: db.collection<Post>('posts'),
    themes: db.collection<Theme>('themes'),
    templates: db.collection<Template>('templates'),
    menus: db.collection<Menu>('menus'),
    forms: db.collection<Form>('forms'),
    submissions: db.collection<SubmissionDoc>('submissions'),
    contentTypes: db.collection<ContentType>('contentTypes'),
    entries: db.collection<Entry>('entries'),
    dataSources: db.collection<DataSource>('dataSources'),
    revisions: db.collection<RevisionDoc>('revisions'),
    users: db.collection<UserDoc>('users'),
    sessions: db.collection<SessionDoc>('sessions'),
    media: new GridFSBucket(db, { bucketName: 'media' }),
    backups: new GridFSBucket(db, { bucketName: 'backups' }),
  };
}

export async function connect(uri: string, dbName?: string) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000, ignoreUndefined: true });
  await client.connect();
  // Sans nom dans l'URI, le pilote utiliserait « test » : on préfère un nom explicite.
  const fromUri = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/.exec(uri)?.[1];
  const store = createStore(client.db(dbName ?? (fromUri ? decodeURIComponent(fromUri) : 'ologicweb')));
  await Promise.all([
    store.users.createIndex({ email: 1 }, { unique: true }),
    store.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    store.pages.createIndex({ slug: 1 }, { unique: true }),
    store.posts.createIndex({ slug: 1 }, { unique: true }),
    store.posts.createIndex({ status: 1, publishedAt: -1 }),
    store.entries.createIndex({ typeId: 1 }),
    store.submissions.createIndex({ formId: 1, createdAt: -1 }),
    store.revisions.createIndex({ pageId: 1, publishedAt: -1 }),
  ]);
  return { client, store };
}
