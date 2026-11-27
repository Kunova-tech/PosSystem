import { useAuthStore } from '@/stores/authStore'
import { ensureMocking } from '@/mocks/runtime'
import { ApiError } from '@/services/httpClient'

export function knowledgeDownloadPath(
  fileUrl: string,
  companyId: string,
): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(companyId)) {
    throw new Error('Select a valid company.')
  }

  if (!fileUrl.startsWith('/api/ai/knowledge/files/')) {
    throw new Error('Invalid Knowledge download URL.')
  }

  const url = new URL(fileUrl, 'http://knowledge.invalid')

  if (
    url.origin !== 'http://knowledge.invalid' ||
    url.hash ||
    fileUrl.split('?')[0] !== url.pathname ||
    !/^\/api\/ai\/knowledge\/files\/[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$/.test(url.pathname) ||
    [...url.searchParams.keys()].length !== 1 ||
    url.searchParams.get('companyId') !== companyId
  ) {
    throw new Error('The file does not belong to the selected company.')
  }

  return url.pathname + url.search
}

function filenameFromHeader(
  header: string | null,
  fallback: string,
): string {
  let name = fallback

  const encoded = header?.match(/filename\*=UTF-8''([^;]+)/i)
  const quoted = header?.match(/filename="([^"]*)"/i)

  if (encoded) {
    try {
      name = decodeURIComponent(encoded[1])
    } catch {
      // Keep the fallback if the filename header is malformed.
    }
  } else if (quoted) {
    name = quoted[1]
  }

  return name.replace(/[\\/\u0000-\u001f\u007f]/g, '_').trim() || 'download'
}

export async function fetchKnowledgeDownload(
  fileUrl: string,
  companyId: string,
  fallbackName: string,
): Promise<{ blob: Blob; filename: string }> {
  const path = knowledgeDownloadPath(fileUrl, companyId)

  await ensureMocking()

  const token = useAuthStore.getState().accessToken

  if (!token?.trim()) {
    throw new Error('Sign in before downloading Knowledge files.')
  }

  const response = await fetch(path, {
    method: 'GET',
    credentials: 'include',
    redirect: 'error',
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (!response.ok) {
    let message = `Download failed. HTTP status: ${response.status}`

    try {
      const body = await response.json()
      if (typeof body?.message === 'string') {
        message = body.message
      }
    } catch {
      // Keep the HTTP status fallback.
    }

    throw new ApiError(message, response.status)
  }

  return {
    blob: await response.blob(),
    filename: filenameFromHeader(
      response.headers.get('Content-Disposition'),
      fallbackName,
    ),
  }
}
