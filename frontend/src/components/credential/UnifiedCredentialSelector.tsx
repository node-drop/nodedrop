import { appIds, apps, connectedApp, googleAccount, googleApps, serviceForNode } from './credentialApps'
import { AppConnection, AppLogo } from './AppConnection'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { GoogleConnection, GoogleLogo } from './GoogleConnection'
import { AutoComplete, type AutoCompleteAction, type AutoCompleteOption } from '@/components/ui/autocomplete'
import { Badge } from '@/components/ui/badge'
import { useCredentialStore } from '@/stores'
import { Credential } from '@/types'
import { Key, Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { CredentialModal } from './CredentialModal'

type ListedCredential = Credential & {
  sharedBy?: { name?: string; email?: string }
  isOwner?: boolean
  permission?: string
}

interface UnifiedCredentialSelectorProps {
  allowedTypes: string[] // Array of credential type names (e.g., ['httpBasicAuth', 'apiKey'])
  value?: string // Selected credential ID
  onChange: (credentialId: string | undefined) => void
  placeholder?: string
  description?: string
  required?: boolean
  error?: string
  disabled?: boolean
  nodeType?: string // Node type for context-specific defaults
}

export function UnifiedCredentialSelector({
  allowedTypes,
  value,
  onChange,
  placeholder = 'Select authentication...',
  description,
  required = false,
  error,
  disabled = false,
  nodeType
}: UnifiedCredentialSelectorProps) {
  const {
    credentials,
    credentialTypes,
    fetchCredentials,
    fetchCredentialTypes
  } = useCredentialStore()

  const googleService = allowedTypes.includes('googleOAuth2') ? serviceForNode(nodeType) : undefined
  const app = appIds.find(id => allowedTypes.includes(id) && (!nodeType || apps[id].nodes.includes(nodeType)))
  const accountName = googleService ? 'Google' : app ? apps[app].name : undefined
  const [connecting, setConnecting] = useState<Credential | 'new' | null>(null)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [selectedCredentialType, setSelectedCredentialType] = useState<string | null>(null)
  const [isFetchingTypes, setIsFetchingTypes] = useState(false)

  // Fetch credentials and types on mount
  useEffect(() => {
    const fetchData = async () => {
      if (credentials.length === 0) {
        fetchCredentials()
      }
      if (credentialTypes.length === 0) {
        setIsFetchingTypes(true)
        await fetchCredentialTypes()
        setIsFetchingTypes(false)
      }
    }
    fetchData()
  }, [credentials.length, credentialTypes.length, fetchCredentials, fetchCredentialTypes])

  // Check if credential types are ready
  const isCredentialTypesReady = credentialTypes.length > 0 && !isFetchingTypes

  // Filter credentials that match any of the allowed types
  // Exclude VIEW-only credentials (they can't be used in workflows)
  const availableCredentials = useMemo<ListedCredential[]>(() => {
    return credentials.filter((cred: ListedCredential) => {
      if (!allowedTypes.includes(cred.type)) return false
      const provider = connectedApp(cred)
      if (provider && provider !== app) return false
      const google = googleAccount(cred)
      if (google && (!googleService || !google.services.includes(googleService))) return false
      
      // If credential is shared with VIEW permission only, exclude it
      return !(cred.sharedBy && cred.permission === 'VIEW')
    })
  }, [credentials, allowedTypes, googleService, app])

  // Convert credentials to AutoComplete options
  const options: AutoCompleteOption[] = useMemo(() => {
    return availableCredentials.map(cred => {
      const credType = credentialTypes.find(ct => ct.name === cred.type)
      return {
        id: cred.id,
        label: cred.name,
        value: cred.id,
        metadata: {
          subtitle: googleAccount(cred) && googleService ? googleApps[googleService] : credType?.displayName || cred.type,
          type: cred.type,
          credentialType: credType
        }
      }
    })
  }, [availableCredentials, credentialTypes, googleService])

  const createManual = (typeName: string) => {
    setSelectedCredentialType(typeName)
    setShowCreateModal(true)
  }

  const accountActions = (): AutoCompleteAction[] | undefined => {
    if (!accountName || disabled) return undefined
    const actions: AutoCompleteAction[] = []
    let hasAccount = !!app && availableCredentials.some(c => connectedApp(c) === app)
    if (googleService) {
      const serviceName = googleApps[googleService]
      for (const credential of credentials as ListedCredential[]) {
        const account = googleAccount(credential)
        if (!account || credential.sharedBy || credential.isOwner === false) continue
        hasAccount = true
        if (account.services.includes(googleService)) continue
        actions.push({
          id: 'allow-' + credential.id,
          label: account.email + ' Allow ' + serviceName,
          content: (
            <>
              <GoogleLogo />
              <span className="flex-1 min-w-0">
                <span className="block truncate font-medium" title={account.email}>{account.email}</span>
                <span className="block text-xs text-muted-foreground">{serviceName} permission required</span>
              </span>
              <Badge variant="outline" className="shrink-0">Allow</Badge>
            </>
          ),
          onSelect: () => setConnecting(credential),
        })
      }
    }

    const label = hasAccount ? 'Connect another ' + accountName + ' account' : googleService ? 'Connect a Google account' : 'Connect ' + accountName
    actions.push({
      id: 'connect-' + (app || 'google'),
      label,
      content: <>{app ? <AppLogo app={app} /> : <Plus className="size-4 shrink-0" />}{label}</>,
      onSelect: () => setConnecting('new'),
    })
    for (const typeName of new Set(allowedTypes)) {
      const type = credentialTypes.find(ct => ct.name === typeName)
      if (!type) continue
      const title = typeName === 'googleOAuth2' ? 'Set up Google OAuth manually' : 'Set up ' + type.displayName + ' manually'
      actions.push({
        id: 'create-' + typeName,
        label: title,
        content: <><Key className="size-4 shrink-0" />{title}</>,
        onSelect: () => createManual(typeName),
      })
    }
    return actions
  }

  const handleCredentialCreated = (credential: Credential) => {
    onChange(credential.id)
    setShowCreateModal(false)
    setSelectedCredentialType(null)
  }

  // Custom render for options to show credential type
  const renderOption = (option: AutoCompleteOption) => {
    const credential = availableCredentials.find(c => c.id === option.id)
    const isSharedWithMe = !!credential?.sharedBy
    
    return (
      <div className="flex items-start gap-2 flex-1 min-w-0">
        {credential && googleAccount(credential) ? <GoogleLogo /> : app && credential && connectedApp(credential) ? <AppLogo app={app} /> : <Key className="size-4 mt-0.5 shrink-0 text-muted-foreground" />}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="text-sm truncate font-medium">{option.label}</p>
            {isSharedWithMe && (
              <Badge variant="secondary" className="text-[9px] h-4 px-1 py-0">
                Shared
              </Badge>
            )}
          </div>
          {option.metadata?.subtitle && (
            <p className="text-xs text-muted-foreground truncate">
              {option.metadata.subtitle}
              {isSharedWithMe && credential?.sharedBy && (
                <span className="ml-1">
                  • by {credential.sharedBy.name || credential.sharedBy.email}
                </span>
              )}
            </p>
          )}
        </div>
      </div>
    )
  }

  // Custom render for selected value
  const renderSelected = (option: AutoCompleteOption) => {
    const credential = availableCredentials.find(c => c.id === option.id)
    const isSharedWithMe = !!credential?.sharedBy
    
    if (credential && (googleAccount(credential) || connectedApp(credential))) {
      return (
        <span className="flex min-w-0 items-center gap-2">
          {app ? <AppLogo app={app} /> : <GoogleLogo />}
          <span className="truncate">{option.label}</span>
          {isSharedWithMe && <Badge variant="secondary">Shared</Badge>}
        </span>
      )
    }

    return (
      <div className="flex items-center gap-1.5">
        <span className="font-medium">{option.label}</span>
        <span className="text-xs text-muted-foreground">
          ({option.metadata?.subtitle})
        </span>
        {isSharedWithMe && (
          <Badge variant="secondary" className="text-[9px] h-4 px-1 py-0">
            Shared
          </Badge>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {description && (
        <p className="text-sm text-muted-foreground">{description}</p>
      )}
      
      <div className="flex gap-2">
        <div className="flex-1 min-w-0">
          <AutoComplete
            value={value || ''}
            onChange={(newValue) => {
              onChange(newValue || undefined)
            }}
            options={options}
            actions={accountActions()}
            placeholder={accountName ? 'Select ' + accountName + ' account' : placeholder}
            searchPlaceholder={accountName ? 'Search accounts…' : 'Search credentials...'}
            emptyMessage="No credentials found"
            noOptionsMessage="No matching credentials"
            icon={accountName ? undefined : <Key className="w-4 h-4" />}
            renderOption={renderOption}
            renderSelected={renderSelected}
            disabled={disabled}
            error={error}
            clearable={!required}
            refreshable={true}
            searchable={true}
          />
        </div>

        {/* Create New Credential Button */}
        {!disabled && !accountName && allowedTypes.length === 1 && (
          <button
            type="button"
            onClick={async () => {
              // Ensure credential types are loaded before opening modal
              if (!isCredentialTypesReady) {
                setIsFetchingTypes(true)
                await fetchCredentialTypes()
                setIsFetchingTypes(false)
              }
              createManual(allowedTypes[0])
            }}
            disabled={isFetchingTypes}
            className="h-9 w-9 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors flex items-center justify-center flex-shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
            title={isFetchingTypes ? "Loading credential types..." : "Create new credential"}
          >
            <Plus className="w-4 h-4" />
          </button>
        )}

        {/* Create New with Type Selection - for multiple allowed types */}
        {!disabled && !accountName && allowedTypes.length > 1 && (
          <div className="relative group">
            <button
              type="button"
              disabled={isFetchingTypes}
              className="h-9 w-9 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors flex items-center justify-center flex-shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
              title={isFetchingTypes ? "Loading credential types..." : "Create new credential"}
            >
              <Plus className="w-4 h-4" />
            </button>
            
            {/* Dropdown menu for selecting credential type */}
            {isCredentialTypesReady && (
              <div className="absolute right-0 mt-1 w-56 bg-white border border-gray-300 rounded-md shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-10">
                <div className="py-1">
                  <div className="px-3 py-2 text-xs font-medium text-gray-500 border-b">
                    Select credential type
                  </div>
                  {allowedTypes.map(typeName => {
                    const credType = credentialTypes.find(ct => ct.name === typeName)
                    return (
                      <button
                        key={typeName}
                        type="button"
                        onClick={async () => {
                          // Ensure credential types are loaded
                          if (!isCredentialTypesReady) {
                            setIsFetchingTypes(true)
                            await fetchCredentialTypes()
                            setIsFetchingTypes(false)
                          }
                          createManual(typeName)
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-gray-50 flex items-center gap-2"
                      >
                        <Key className="w-4 h-4 text-gray-400" />
                        <span className="text-sm">{credType?.displayName || typeName}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {!disabled && app && (
        <Dialog open={connecting === 'new'} onOpenChange={open => { if (!open) setConnecting(null) }}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogTitle>Connect {apps[app].name}</DialogTitle>
            <AppConnection app={app} onConnected={id => { setConnecting(null); onChange(id) }} />
          </DialogContent>
        </Dialog>
      )}
      {!disabled && googleService && (
        <Dialog open={!!connecting} onOpenChange={open => { if (!open) setConnecting(null) }}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogTitle>{googleApps[googleService]}</DialogTitle>
            {connecting && <GoogleConnection service={googleService} credential={connecting === 'new' ? undefined : connecting}
              onConnected={id => { setConnecting(null); onChange(id) }} />}
          </DialogContent>
        </Dialog>
      )}

      {/* Credential Creation Modal */}
      {selectedCredentialType && (() => {
        const credType = credentialTypes.find(ct => ct.name === selectedCredentialType)
        return credType ? (
          <CredentialModal
            open={showCreateModal}
            credentialType={credType}
            onClose={() => {
              setShowCreateModal(false)
              setSelectedCredentialType(null)
            }}
            onSave={handleCredentialCreated}
            nodeType={nodeType}
          />
        ) : null
      })()}
    </div>
  )
}
