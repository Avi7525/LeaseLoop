const BASE = import.meta.env.VITE_API_URL ||
    'http://localhost:5001/api';

export async function request(path, {
    method = 'GET',
    body,
    token
} = {}) {
    const response = await fetch(BASE + path, {
        method,
        headers: {
            ...(body !== undefined ? {
                'Content-Type': 'application/json'
            } : {}),
            ...(token ? {
                Authorization: `Bearer ${token}`
            } : {})
        },
        ...(body !== undefined ? {
            body: JSON.stringify(body)
        } : {})
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        const error = new Error(
            result.message || `Request failed (${response.status})`
        );

        error.status = response.status;
        throw error;
    }

    return result.data ?? result;
}

export async function download(path, token, filename) {
    const response = await fetch(BASE + path, {
        headers: {
            Authorization: `Bearer ${token}`
        }
    });

    if (!response.ok) {
        throw new Error(`Download failed (${response.status})`);
    }

    const blob = await response.blob();

    if (!blob.type.includes('pdf')) {
        throw new Error('Server did not return a PDF');
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
