import { Sequelize } from 'sequelize'
import chalk from 'chalk'
import { sqliteAdapter } from './sqlite-adapter.js'

export const sequelize = new Sequelize({
    dialect: 'sqlite',
    dialectModule: sqliteAdapter,
    storage: 'data/app.sqlite',
    logging: false,
})

export async function initDatabase() {
    console.log(chalk.yellow('Initializing database...'))
    await sequelize.sync()
    console.log(chalk.green('Database synced successfully!'))
}
