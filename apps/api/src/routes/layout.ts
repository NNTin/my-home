import { UseHomeParams } from '@my-home/shared';
import {
  LayoutBaseline,
  LayoutDecision,
  LayoutEditInput,
  LayoutProposal,
  LayoutProposalList,
  LayoutProposalListQuery,
  LayoutProposalParams,
  LayoutProposalQuery,
} from '@my-home/shared/layout';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { resolveActor } from '../core/actor';
import type { Config } from '../core/config';
import { fails, refused } from '../core/errors';
import { layoutStore } from '../db/layout';
import type { Db } from '../db/types';

type LayoutConfig = Pick<Config, 'agentUsernames' | 'env' | 'userdataTrashRetentionDays'>;

export const layoutRoutes =
  (db: Db, config: LayoutConfig): FastifyPluginAsyncZod =>
  async (app) => {
    const store = layoutStore(db, config.userdataTrashRetentionDays);
    function owner(request: FastifyRequest) {
      const actor = resolveActor(request.headers, config);
      if (actor.actor !== 'owner' || (actor.source !== 'identity' && config.env === 'production'))
        throw refused('forbidden', 'Layout proposals require an owner session');
      return actor;
    }
    const failures = {
      ...fails.forbidden,
      ...fails.invalid,
      ...fails.conflict,
      ...fails.gone,
      ...fails.unfit,
    };

    app.get(
      '/homes/:homeId/layout',
      {
        schema: { params: UseHomeParams, response: { 200: LayoutBaseline, ...failures } },
      },
      (request) => {
        owner(request);
        return store.baseline(request.params.homeId);
      },
    );

    app.get(
      '/homes/:homeId/layout/proposals',
      {
        schema: {
          params: UseHomeParams,
          querystring: LayoutProposalListQuery,
          response: { 200: LayoutProposalList, ...failures },
        },
      },
      async (request) => {
        owner(request);
        return { items: await store.list(request.params.homeId, request.query) };
      },
    );

    app.get(
      '/homes/:homeId/layout/proposals/:proposalId',
      {
        schema: {
          params: LayoutProposalParams,
          querystring: LayoutProposalQuery,
          response: { 200: LayoutProposal, ...failures },
        },
      },
      (request) => {
        owner(request);
        return store.read(request.params.homeId, request.params.proposalId, request.query.version);
      },
    );

    app.put(
      '/homes/:homeId/layout/proposals/:proposalId',
      {
        schema: {
          params: LayoutProposalParams,
          body: LayoutEditInput,
          response: { 200: LayoutProposal, ...failures },
        },
      },
      (request) => {
        owner(request);
        return store.put(request.params.homeId, request.params.proposalId, request.body);
      },
    );

    app.post(
      '/homes/:homeId/layout/proposals/:proposalId/decision',
      {
        schema: {
          params: LayoutProposalParams,
          body: LayoutDecision,
          response: { 200: LayoutProposal, ...failures },
        },
      },
      (request) =>
        store.decide(
          request.params.homeId,
          request.params.proposalId,
          request.body,
          owner(request),
        ),
    );
  };
