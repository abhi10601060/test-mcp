#!/usr/bin/env node

/**
 * Weather Forecast MCP Server
 * 
 * This MCP server provides real-time weather forecast information for any location worldwide.
 * It uses wttr.in, a free weather API that requires no API key.
 * Demonstrates the Model Context Protocol implementation using TypeScript.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
    CallToolRequestSchema,
    ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

/**
 * Fetch real weather data from wttr.in (free, no API key required)
 * wttr.in is a console-oriented weather service that provides global weather data
 */
async function getWeatherForecast(location: string): Promise<{
    location: string;
    current: {
        temperature: number;
        condition: string;
        humidity: number;
        windSpeed: number;
        feelsLike: number;
    };
    forecast: Array<{
        day: string;
        date: string;
        high: number;
        low: number;
        condition: string;
        precipitation: number;
    }>;
}> {
    try {
        // wttr.in API endpoint - format=j1 returns JSON
        const url = `https://wttr.in/${encodeURIComponent(location)}?format=j1`;

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error(`Weather API returned status ${response.status}`);
        }

        const data: any = await response.json();

        // Parse current weather
        const current = data.current_condition[0];

        // Parse forecast data (next 3 days)
        const forecastDays = data.weather.slice(0, 3).map((day: any) => {
            const date = new Date(day.date);
            const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

            return {
                day: dayNames[date.getDay()],
                date: day.date,
                high: parseInt(day.maxtempC),
                low: parseInt(day.mintempC),
                condition: day.hourly[4].weatherDesc[0].value, // Noon weather description
                precipitation: parseInt(day.hourly[4].chanceofrain),
            };
        });

        return {
            location: data.nearest_area[0].areaName[0].value,
            current: {
                temperature: parseInt(current.temp_C),
                condition: current.weatherDesc[0].value,
                humidity: parseInt(current.humidity),
                windSpeed: parseInt(current.windspeedKmph),
                feelsLike: parseInt(current.FeelsLikeC),
            },
            forecast: forecastDays,
        };
    } catch (error) {
        // Fallback error with helpful message
        throw new Error(
            `Failed to fetch weather for "${location}". ` +
            `Please check the location name and try again. ` +
            `Error: ${error instanceof Error ? error.message : 'Unknown error'}`
        );
    }
}

function createServer() {
    // Create the MCP server instance
    const server = new Server(
        {
            name: "weather-forecast-server",
            version: "1.0.0",
        },
        {
            capabilities: {
                tools: {},
            },
        }
    );

    // Define the input schema for the weather tool using Zod
    const GetWeatherArgsSchema = z.object({
        location: z
            .string()
            .describe("The location to get weather forecast for (e.g., 'New York', 'London', 'Tokyo')"),
    });

    /**
     * Register the list tools handler
     * This tells MCP clients what tools are available
     */
    server.setRequestHandler(ListToolsRequestSchema, async () => {
        return {
            tools: [
                {
                    name: "get_weather_forecast",
                    description:
                        "Get real-time current weather and 3-day forecast for any location worldwide using wttr.in API. Returns temperature, conditions, humidity, wind speed, feels-like temperature, and precipitation probability. No API key required.",
                    inputSchema: {
                        type: "object",
                        properties: {
                            location: {
                                type: "string",
                                description:
                                    "The location to get weather forecast for (e.g., 'New York', 'London', 'Tokyo', 'Paris')",
                            },
                        },
                        required: ["location"],
                    },
                },
            ],
        };
    });

    /**
     * Register the call tool handler
     * This executes when a client calls one of our tools
     */
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
        if (request.params.name === "get_weather_forecast") {
            try {
                // Validate the input arguments
                const args = GetWeatherArgsSchema.parse(request.params.arguments);

                // Get the weather forecast (now async with real API)
                const forecast = await getWeatherForecast(args.location);

                // Format the response
                const responseText = `
🌤️  Weather Forecast for ${forecast.location}

CURRENT CONDITIONS:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🌡️  Temperature: ${forecast.current.temperature}°C
🤚 Feels Like: ${forecast.current.feelsLike}°C
☁️  Condition: ${forecast.current.condition}
💧 Humidity: ${forecast.current.humidity}%
💨 Wind Speed: ${forecast.current.windSpeed} km/h

3-DAY FORECAST:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${forecast.forecast.map(day => `
📅 ${day.day} (${day.date})
   High: ${day.high}°C | Low: ${day.low}°C
   ${day.condition}
   Rain Chance: ${day.precipitation}%
`).join('')}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Data provided by wttr.in
    `.trim();

                return {
                    content: [
                        {
                            type: "text",
                            text: responseText,
                        },
                    ],
                };
            } catch (error) {
                // Return error message to the user
                return {
                    content: [
                        {
                            type: "text",
                            text: `❌ Error: ${error instanceof Error ? error.message : "Failed to fetch weather data"}`,
                        },
                    ],
                    isError: true,
                };
            }
        }

        throw new Error(`Unknown tool: ${request.params.name}`);
    });

    return server;
}

/**
 * Start the server
 * This sets up stdio transport and connects the server
 */
async function main() {
    const server = createServer();
    // Create stdio transport for local communication
    const transport = new StdioServerTransport();

    // Connect the server to the transport
    try {
        await server.connect(transport);
    } catch (error) {
        // If a client tries to reconnect without restarting the process,
        // prefer exiting so the client can spawn a fresh process.
        console.error("Failed to connect transport:", error);
        process.exit(1);
    }

    // Log to stderr (stdout is used for MCP protocol)
    console.error("Weather Forecast MCP Server running on stdio");

    const shutdown = async () => {
        try {
            await transport.close();
        } catch {
            // ignore
        }
        try {
            await server.close();
        } catch {
            // ignore
        }
        process.exit(0);
    };

    // When Continue disconnects, stdin typically ends. Exit so it can respawn.
    process.stdin.on("end", shutdown);
    process.stdin.on("close", shutdown);
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
}

// Run the server
main().catch((error) => {
    console.error("Fatal error:", error);
    process.exit(1);
});