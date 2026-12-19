### Multiplayer AI Harness
Brief: Several people join the same chat room in real time and the AI replies to everyone in it. It can also do task work for the group, not just chat. 

## Requirements
- Real time chat
- User create room with AI in it
- User can invite another user via a room link
- User does not need to be login, only nickname
- AI is named participant (not on the backround)
- AI should only response when it mentioned
- AI replies should visible to everyone 
- AI knows the history of the chat, who said what
- User can ask AI to do Tasks. 
- The result of the tasks can produce markdown or html
- The result of the tasks can be previewed or downloaded by the users
- The result of the tasks can only be edited by the AI
- The result of the tasks show who ask to create or edit the file
- The application should have a good UI
- The application should also accessible from desktop and mobile web application

## Out Of Scope
- Real Authentication (Login)
- Room invitation through email
- AI model can be customized
- Usage Cost / Token Limit
- The result of the tasks is workspace files (pptx, xlsx, docx)

## Stack
- Monorepo: Turborepo
- Frontend: React + Vite 
- Backend: Node.js + Websocket
- Frontend Deployment: Vercel
- Backend Deployment: Railway
- DB: PostgreSQL + Prisma
- Model: Vercel AI Gateway 