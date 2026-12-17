/**
 * CredentialService Factory
 *
 * This file provides the CredentialService implementation using Drizzle ORM.
 */

import { CredentialServiceDrizzle } from './CredentialService.drizzle';
import { logger } from '../utils/logger';

// Type definitions for the service interface
export interface ICredentialService {
  registerCoreCredentials(): void;
  registerCredentialType(credentialType: any): void;
  unregisterCredentialType(credentialTypeName: string): void;
  createCredential(
    userId: string,
    name: string,
    type: string,
    data: any,
    expiresAt?: Date,
    options?: any
  ): Promise<any>;
  getCredential(id: string, userId: string, options?: { workspaceId: string }): Promise<any>;
  getCredentials(userId: string, type?: string, options?: any): ReturnType<CredentialServiceDrizzle["getCredentials"]>;
  updateCredential(id: string, userId: string, updates: any, workspaceId?: string): Promise<any>;
  deleteCredential(id: string, userId: string, workspaceId: string): Promise<void>;
  getCredentialForExecution(credentialId: string, userId: string, workspaceId?: string): Promise<any>;
  testCredential(type: string, data: any): Promise<any>;
  getExpiringCredentials(userId: string, warningDays?: number, options?: { workspaceId: string }): Promise<any>;
  rotateCredential(id: string, userId: string, newData: any, workspaceId: string): Promise<any>;
  getCredentialTypes(): any[];
  getCredentialType(type: string): any;
  shareCredential(
    credentialId: string,
    ownerUserId: string,
    shareWithUserId: string,
    permission?: string,
    sharedByUserId?: string
  ): Promise<any>;
  shareCredentialWithTeam(
    credentialId: string,
    ownerUserId: string,
    teamId: string,
    permission?: string,
    sharedByUserId?: string
  ): Promise<any>;
  unshareCredential(
    credentialId: string,
    ownerUserId: string,
    shareWithUserId: string
  ): Promise<void>;
  unshareCredentialFromTeam(
    credentialId: string,
    ownerUserId: string,
    teamId: string
  ): Promise<void>;
  getCredentialShares(credentialId: string, ownerUserId: string): ReturnType<CredentialServiceDrizzle["getCredentialShares"]>;
  updateSharePermission(
    credentialId: string,
    ownerUserId: string,
    shareWithUserId: string,
    newPermission: string
  ): Promise<any>;
  updateTeamSharePermission(
    credentialId: string,
    ownerUserId: string,
    teamId: string,
    newPermission: string
  ): Promise<any>;
  getSharedCredentials(userId: string, options?: { workspaceId: string }): Promise<any>;
}

/**
 * Get the CredentialService implementation (Drizzle ORM)
 */
export function getCredentialService(): ICredentialService {
  logger.debug('Initializing Drizzle CredentialService');
  return new CredentialServiceDrizzle();
}

/**
 * Export the service instance
 */
export const credentialServiceDrizzle = getCredentialService();

// Re-export types from Drizzle implementation
export { CredentialServiceDrizzle };
