import { Entry } from '../../steps/Entry';
import { Login } from '../../steps/Login';

import { CheckHitEnterInputMoreThanThreeSpaces } from '.';

CheckHitEnterInputMoreThanThreeSpaces({ Login: [Entry, Login] });
