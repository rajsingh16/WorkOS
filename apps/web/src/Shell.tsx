import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Archive,
  Building2,
  ChevronRight,
  Folder,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Users,
} from 'lucide-react'
import { api, cache, message, pages } from './api'
import { eligible, parsePath, type Resource, type User, type Member } from './domain'
import { Avatar, Brand, Modal, State } from './ui'
import BoardPage from './BoardPage'

export default function Shell({
  user,
  exit,
  theme,
}: {
  user: User
  exit: () => void
  theme: ReactNode
}) {
  const [path, setPath] = useState(location.pathname),
    [menu, setMenu] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  useEffect(() => {
    const pop = () => {
      setPath(location.pathname)
      setMenu('')
    }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
  function navigate(to: string) {
    history.pushState(null, '', to)
    setPath(to)
    setMenu('')
  }
  const route = parsePath(path)
  const orgs = useQuery({
    queryKey: ['organizations'],
    queryFn: () => api<(Resource & { role: string })[]>('/organizations'),
  })
  const org = route?.org ? orgs.data?.find((o) => o.id === route.org) : orgs.data?.[0]
  const admin = ['owner', 'admin'].includes(org?.role || '')
  const orgPath = '/organizations/' + org?.id,
    wsPath = orgPath + '/workspaces'
  const spaces = useQuery({
    queryKey: [wsPath, admin],
    enabled: !!org,
    queryFn: async () => [
      ...(await pages<Resource>(wsPath)),
      ...(admin ? await pages<Resource>(wsPath + '?status=archived') : []),
    ],
  })
  const space = route?.space ? spaces.data?.find((s) => s.id === route.space) : spaces.data?.[0]
  const spacePath = wsPath + '/' + space?.id,
    projectsPath = spacePath + '/projects'
  const projects = useQuery({
    queryKey: [projectsPath],
    enabled: !!space,
    queryFn: () => pages<Resource>(projectsPath + '?includeArchived=true'),
  })
  const project = route?.project
    ? projects.data?.find((p) => p.id === route.project)
    : projects.data?.[0]
  const projectPath = projectsPath + '/' + project?.id
  const members = useQuery({
    queryKey: [orgPath, 'members'],
    enabled: !!org,
    queryFn: () => api<Member[]>(orgPath + '/members'),
  })
  const team = useQuery({
    queryKey: [spacePath, 'members'],
    enabled: !!space,
    queryFn: () => api<{ userId: string }[]>(spacePath + '/members'),
  })
  const people = members.data ?? []
  const choices = eligible(people, team.data ?? [])
  const missing =
    !route ||
    !!(
      (route.org && orgs.data && !org) ||
      (route.space && spaces.data && !space) ||
      (route.project && projects.data && !project)
    )
  useEffect(() => {
    if (project && !missing && path !== projectPath + '/board') {
      history.replaceState(null, '', projectPath + '/board')
      window.dispatchEvent(new PopStateEvent('popstate'))
    }
  }, [projectPath, project, path, missing])
  const failure = orgs.error || spaces.error || projects.error
  const close = () => {
    setError('')
    setMenu('')
  }
  const navigation = (
    <>
      <Brand />
      {org && (
        <label className="org">
          <Building2 />
          <select
            aria-label="Organization"
            value={org.id}
            onChange={(e) => navigate('/organizations/' + e.target.value)}
          >
            {orgs.data?.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="nav-title">
        Workspaces
        {admin && (
          <button className="icon" aria-label="New workspace" onClick={() => setMenu('workspace')}>
            <Plus />
          </button>
        )}
      </div>
      {spaces.data?.map((s) => (
        <button
          className={'nav ' + (space === s ? 'current' : '')}
          key={s.id}
          onClick={() => navigate(wsPath + '/' + s.id)}
        >
          {s.status === 'archived' ? <Archive /> : <Folder />}
          <span>{s.name}</span>
        </button>
      ))}
      {space && (
        <>
          <div className="nav-title">
            Projects
            {(admin || org?.role === 'manager') && space.status === 'active' && (
              <button className="icon" aria-label="New project" onClick={() => setMenu('project')}>
                <Plus />
              </button>
            )}
          </div>
          {projects.data?.map((p) => (
            <a
              aria-current={project === p ? 'page' : undefined}
              key={p.id}
              className={'nav ' + (project === p ? 'selected' : '')}
              href={projectsPath + '/' + p.id + '/board'}
              onClick={(e) => {
                if (!e.ctrlKey && !e.metaKey) {
                  e.preventDefault()
                  navigate(e.currentTarget.pathname)
                }
              }}
            >
              {p.status === 'archived' ? <Archive /> : <LayoutDashboard />}
              <span>{p.name}</span>
            </a>
          ))}
        </>
      )}
      {org && (
        <button className="nav bottom" onClick={() => setMenu('members')}>
          <Users />
          Organization members
        </button>
      )}
    </>
  )
  return (
    <div className="shell">
      <aside>{navigation}</aside>
      <main className="work">
        <header>
          <button className="mobile icon" aria-label="Navigation" onClick={() => setMenu('nav')}>
            <Menu />
          </button>
          <div className="crumb">
            <span>{space?.name || org?.name || 'WorkOS'}</span>
            {project && (
              <>
                <ChevronRight />
                <strong>{project.name}</strong>
              </>
            )}
          </div>
          {theme}
          <button className="icon" aria-label="Account" onClick={() => setMenu('account')}>
            <Avatar name={user.name} />
          </button>
        </header>
        {missing ? (
          <State
            text="This location is unavailable or you no longer have access."
            retry={() => navigate('/')}
          />
        ) : failure ? (
          <State text={message(failure)} retry={() => void cache.invalidateQueries()} />
        ) : !orgs.data || (org && !spaces.data) || (space && !projects.data) ? (
          <State text="Loading projects…" />
        ) : !project ? (
          <State
            text={
              !org
                ? 'No accessible organizations.'
                : !space
                  ? 'No accessible workspaces.'
                  : 'No accessible projects.'
            }
          />
        ) : (
          <BoardPage
            key={projectPath}
            path={projectPath}
            user={user}
            people={people}
            choices={choices}
            directoryError={!!(members.error || team.error)}
          />
        )}
      </main>
      {menu === 'nav' && (
        <Modal title="Navigation" close={close}>
          <nav>{navigation}</nav>
        </Modal>
      )}
      {menu === 'account' && (
        <Modal title="Your account" close={close}>
          <h3>{user.name}</h3>
          <p>{user.email}</p>
          <button onClick={exit}>
            <LogOut />
            Sign out
          </button>
        </Modal>
      )}
      {menu === 'members' && (
        <Modal title="Organization members" close={close}>
          {members.error
            ? message(members.error)
            : members.isPending
              ? 'Loading…'
              : people.map((p) => (
                  <div className="person" key={p.userId}>
                    <Avatar name={p.name} />
                    {p.name}
                    <small>{p.role}</small>
                  </div>
                ))}
        </Modal>
      )}
      {(menu === 'project' || menu === 'workspace') && (
        <Modal title={'New ' + menu} close={close} busy={busy}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (busy) return
              setBusy(true)
              const url = menu === 'project' ? projectsPath : wsPath
              try {
                const item = await api<Resource>(url, 'POST', {
                  name: new FormData(e.currentTarget).get('name'),
                })
                await cache.invalidateQueries({ queryKey: [url] })
                navigate(url + '/' + item.id + (menu === 'project' ? '/board' : ''))
              } catch (e) {
                setError(message(e))
              } finally {
                setBusy(false)
              }
            }}
          >
            <label>
              Name
              <input name="name" required minLength={2} maxLength={100} />
            </label>
            {error && <span role="alert">{error}</span>}
            <button className="primary" disabled={busy}>
              Create {menu}
            </button>
          </form>
        </Modal>
      )}
    </div>
  )
}
