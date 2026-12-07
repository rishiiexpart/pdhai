/* eslint-disable */

// @ts-nocheck

// noinspection JSUnusedGlobalSymbols

// This file is generated from the files in the routes folder. Don't edit it: it is written again when a route file is added, removed or renamed.

import { Route as rootRouteImport } from './routes/__root'
import { Route as IndexRouteImport } from './routes/index'
import { Route as CreateDppRouteImport } from './routes/create-dpp'
import { Route as MimiRouteImport } from './routes/mimi'
import { Route as OwnerRouteImport } from './routes/owner'

const IndexRoute = IndexRouteImport.update({
  id: '/',
  path: '/',
  getParentRoute: () => rootRouteImport,
} as any)
const CreateDppRoute = CreateDppRouteImport.update({
  id: '/create-dpp',
  path: '/create-dpp',
  getParentRoute: () => rootRouteImport,
} as any)
const MimiRoute = MimiRouteImport.update({
  id: '/mimi',
  path: '/mimi',
  getParentRoute: () => rootRouteImport,
} as any)
const OwnerRoute = OwnerRouteImport.update({
  id: '/owner',
  path: '/owner',
  getParentRoute: () => rootRouteImport,
} as any)

export interface FileRoutesByFullPath {
  '/': typeof IndexRoute
  '/create-dpp': typeof CreateDppRoute
  '/mimi': typeof MimiRoute
  '/owner': typeof OwnerRoute
}
export interface FileRoutesByTo {
  '/': typeof IndexRoute
  '/create-dpp': typeof CreateDppRoute
  '/mimi': typeof MimiRoute
  '/owner': typeof OwnerRoute
}
export interface FileRoutesById {
  __root__: typeof rootRouteImport
  '/': typeof IndexRoute
  '/create-dpp': typeof CreateDppRoute
  '/mimi': typeof MimiRoute
  '/owner': typeof OwnerRoute
}
export interface FileRouteTypes {
  fileRoutesByFullPath: FileRoutesByFullPath
  fullPaths:
    | '/'
    | '/create-dpp'
    | '/mimi'
    | '/owner'
  fileRoutesByTo: FileRoutesByTo
  to:
    | '/'
    | '/create-dpp'
    | '/mimi'
    | '/owner'
  id:
    | '__root__'
    | '/'
    | '/create-dpp'
    | '/mimi'
    | '/owner'
  fileRoutesById: FileRoutesById
}
export interface RootRouteChildren {
  IndexRoute: typeof IndexRoute
  CreateDppRoute: typeof CreateDppRoute
  MimiRoute: typeof MimiRoute
  OwnerRoute: typeof OwnerRoute
}

declare module '@tanstack/react-router' {
  interface FileRoutesByPath {
    '/': {
      id: '/'
      path: '/'
      fullPath: '/'
      preLoaderRoute: typeof IndexRouteImport
      parentRoute: typeof rootRouteImport
    }
    '/create-dpp': {
      id: '/create-dpp'
      path: '/create-dpp'
      fullPath: '/create-dpp'
      preLoaderRoute: typeof CreateDppRouteImport
      parentRoute: typeof rootRouteImport
    }
    '/mimi': {
      id: '/mimi'
      path: '/mimi'
      fullPath: '/mimi'
      preLoaderRoute: typeof MimiRouteImport
      parentRoute: typeof rootRouteImport
    }
    '/owner': {
      id: '/owner'
      path: '/owner'
      fullPath: '/owner'
      preLoaderRoute: typeof OwnerRouteImport
      parentRoute: typeof rootRouteImport
    }
  }
}

const rootRouteChildren: RootRouteChildren = {
  IndexRoute: IndexRoute,
  CreateDppRoute: CreateDppRoute,
  MimiRoute: MimiRoute,
  OwnerRoute: OwnerRoute,
}
export const routeTree = rootRouteImport
  ._addFileChildren(rootRouteChildren)
  ._addFileTypes<FileRouteTypes>()
