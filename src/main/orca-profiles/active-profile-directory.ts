import { readFile } from 'node:fs/promises'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { DEFAULT_LOCAL_ORCA_PROFILE_ID } from '../../shared/orca-profiles/orca-profiles'
import { normalizeProfileIndex } from './profile-index-schema'
import {
  getOrcaProfileDirectory,
  getOrcaProfileIndexPath,
  getProfileUserDataPath
} from './profile-storage-paths'

/** The running profile's folder, without the synchronous repair startup already did. */
export async function readActiveProfileDirectory(): Promise<string> {
  const userDataPath = getProfileUserDataPath()
  const indexPath = getOrcaProfileIndexPath(userDataPath)
  let damaged = false
  for (const path of [indexPath, `${indexPath}.bak`]) {
    try {
      const index = normalizeProfileIndex(JSON.parse(await readFile(path, 'utf8')))
      if (index) {
        return getOrcaProfileDirectory(index.activeProfileId, userDataPath)
      }
      damaged = true
    } catch (error) {
      damaged ||= !isDefinitiveAbsence(error)
    }
  }
  // Only a missing index means the default profile; a damaged one may name another.
  if (damaged) {
    throw new Error(`Could not read active profile index ${indexPath}`)
  }
  return getOrcaProfileDirectory(DEFAULT_LOCAL_ORCA_PROFILE_ID, userDataPath)
}
