// What a service declares about itself, for the clients choosing between
// services (see docs/transcription-service-declaration.md).
const SECURITY_LEVEL = require(`${process.cwd()}/lib/securityLevel.js`)

// Service table columns holding the declaration of a registration payload.
function declarationColumns(data) {
    return {
        security_level: SECURITY_LEVEL.validate(data.security_level),
        accoustic: toText(data.accoustic),
        model_quality: toText(data.model_quality),
        model_type: toText(data.model_type),
        language: toText(data.language)
    }
}

function toText(value) {
    if (value === undefined || value === null || value === '') return null
    return String(value)
}

module.exports = {
    declarationColumns
}
