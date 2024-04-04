package lonelylang.com.server.event;

import lonelylang.com.poker.entity.ClientSide;
import lonelylang.com.poker.entity.Room;
import lonelylang.com.server.ServerContext;
import lonelylang.com.server.common.JsonUtils;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

//出牌重定向
public class ServerEventListener_CODE_GAME_POKER_PLAY_REDIRECT implements ServerEventListener{


    @Override
    public void call(ClientSide client, String data) {

         Room room = ServerContext.getRoomId(client.getRoomId());
         Map<String,Object> datas = JsonUtils.fromJson(data, Map.class);

        List<Map<String,Object>> clients=new ArrayList<>(3);
        for (ClientSide clientSide: room.getClientSideList()) {


        }


    }
}
