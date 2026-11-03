function Controller(p?: string): any { return () => {}; }
function Get(p?: string): any { return () => {}; }

@Controller('users')
export class UsersController {
  @Get('profile')
  getProfile() {
    return 'profile';
  }
}
