export function folderMatches(promptFolder: string, selectedFolder: string): boolean {
  return selectedFolder === 'all' || promptFolder === selectedFolder || promptFolder.startsWith(`${selectedFolder}/`)
}
