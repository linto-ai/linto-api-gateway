const debug = require('debug')('saas-api-gateway:components:api-watcher:controllers:lib:refresh-declaration')
const sql = require(`${process.cwd()}/lib/sqlite`)
const { declarationColumns } = require(`${process.cwd()}/lib/serviceDeclaration.js`)

// Returns false when the service declares the same values as stored.
module.exports = async function refreshDeclaration(stored, service) {
    const declaration = declarationColumns(service)
    const changed = Object.keys(declaration).filter(column => (stored[column] ?? null) !== declaration[column])
    if (changed.length === 0) return false

    debug(`Service ${service.serviceName} declares a new ${changed.join(', ')}`)
    await sql.updateServiceDeclaration(service.serviceName, declaration)
    return true
}
